const fs = require('fs');
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const FileAsset = require('../models/FileAsset');
const { authMiddleware, requireNonReadOnly } = require('../middleware/auth');
const { createSecureUpload, STORAGE_ROOT, safeDeleteStoredFile } = require('../middleware/upload');
const { canAccessHrConfidential } = require('../utils/roles');

const router = express.Router();

router.use(authMiddleware);

const uploadMiddleware = createSecureUpload({
    subDir: 'private',
    fieldName: 'file',
    allowDocuments: true
});

router.get('/', async (req, res, next) => {
    try {
        const { category, employeeId, taskId } = req.query;
        const filter = { isArchived: { $ne: true } };
        if (category && category !== 'all') filter.category = category;
        if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) filter.employeeId = employeeId;
        if (taskId && mongoose.Types.ObjectId.isValid(taskId)) filter.taskId = taskId;

        const isHr = canAccessHrConfidential(req.user);
        if (!isHr) {
            filter.$or = [
                { visibility: { $in: ['public', 'private'] } },
                ...(req.user.employeeId ? [{ employeeId: req.user.employeeId }] : []),
                { uploadedBy: req.user.id }
            ];
        }

        const files = await FileAsset.find(filter).sort({ createdAt: -1 }).limit(200).lean();
        res.json({ data: files });
    } catch (err) {
        next(err);
    }
});

router.post('/upload', requireNonReadOnly, uploadMiddleware, async (req, res, next) => {
    try {
        if (!req.savedFile) {
            return res.status(400).json({ message: 'No file uploaded' });
        }

        const body = req.body || {};
        const asset = await FileAsset.create({
            originalName: req.file.originalname,
            storedName: req.savedFile.filename,
            relativePath: req.savedFile.relativePath,
            mimeType: req.file.mimetype,
            sizeBytes: req.file.size,
            category: body.category || 'other',
            visibility: body.visibility || 'private',
            employeeId: body.employeeId && mongoose.isValidObjectId(body.employeeId) ? body.employeeId : null,
            taskId: body.taskId && mongoose.isValidObjectId(body.taskId) ? body.taskId : null,
            department: String(body.department || req.user.department || '').trim(),
            expiryDate: String(body.expiryDate || '').trim(),
            uploadedBy: req.user.id
        });

        res.status(201).json(asset);
    } catch (err) {
        if (req.savedFile) safeDeleteStoredFile(req.savedFile.relativePath);
        next(err);
    }
});

router.get('/:id/download', async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid file id' });
        }
        const asset = await FileAsset.findById(req.params.id).lean();
        if (!asset || asset.isArchived) {
            return res.status(404).json({ message: 'File not found' });
        }

        if (asset.visibility === 'hr_confidential') {
            const isHr = canAccessHrConfidential(req.user);
            const isOwnerEmp = req.user.employeeId && asset.employeeId && String(req.user.employeeId) === String(asset.employeeId);
            if (!isHr && !isOwnerEmp) {
                return res.status(403).json({ message: 'Access denied to confidential document' });
            }
        }

        const absPath = path.resolve(STORAGE_ROOT, asset.relativePath);
        if (!absPath.startsWith(path.resolve(STORAGE_ROOT)) || !fs.existsSync(absPath)) {
            return res.status(404).json({ message: 'File missing on storage' });
        }

        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(asset.originalName)}"`);
        res.setHeader('Content-Type', asset.mimeType || 'application/octet-stream');
        fs.createReadStream(absPath).pipe(res);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id', requireNonReadOnly, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid file id' });
        }
        const asset = await FileAsset.findByIdAndUpdate(
            req.params.id,
            { $set: { isArchived: true } },
            { returnDocument: 'after' }
        );
        if (!asset) return res.status(404).json({ message: 'File not found' });
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
