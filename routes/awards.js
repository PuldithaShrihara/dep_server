const express = require('express');
const mongoose = require('mongoose');
const { Award } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess, requireWriteAccess } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware);

router.get('/', async (req, res, next) => {
    try {
        const filter = {};
        if (req.query.category && req.query.category !== 'all') filter.category = req.query.category;
        if (req.query.status && req.query.status !== 'all') filter.approvalStatus = req.query.status;
        const awards = await Award.find(filter)
            .populate('employeeId', 'fullName employeeCode department departmentName designation')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ awards });
    } catch (err) {
        next(err);
    }
});

router.post('/', requireHrAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!mongoose.isValidObjectId(b.employeeId) || !b.title || !b.category) {
            return res.status(400).json({ message: 'Valid employeeId, category, and title are required' });
        }
        const doc = await Award.create({
            organizationId: req.user.organizationId || null,
            category: b.category,
            title: String(b.title).trim(),
            employeeId: b.employeeId,
            period: String(b.period || ''),
            criteriaNotes: String(b.criteriaNotes || ''),
            nominatedBy: req.user.fullName || req.user.username,
            approvalStatus: 'Nominated',
            recognitionRemarks: String(b.recognitionRemarks || '')
        });
        res.status(201).json(doc);
    } catch (err) {
        next(err);
    }
});

// Approvals require explicit HR authorization (never auto-issue incentives without approval)
router.patch('/:id/decision', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid award id' });
        const { approvalStatus = 'Approved', recognitionRemarks } = req.body || {};
        if (!['Under Review', 'Approved', 'Rejected'].includes(approvalStatus)) {
            return res.status(400).json({ message: 'Invalid approvalStatus' });
        }
        const update = {
            approvalStatus,
            approvedBy: req.user.id,
            approvedAt: new Date()
        };
        if (approvalStatus === 'Approved') update.awardedDate = new Date().toISOString().slice(0, 10);
        if (recognitionRemarks !== undefined) update.recognitionRemarks = String(recognitionRemarks);

        const doc = await Award.findByIdAndUpdate(req.params.id, { $set: update }, { returnDocument: 'after' });
        if (!doc) return res.status(404).json({ message: 'Award record not found' });

        await recordAudit({ req, action: `AWARD_${approvalStatus.toUpperCase()}`, module: 'awards', resourceType: 'Award', resourceId: doc._id, summary: `Award "${doc.title}" marked ${approvalStatus}` });
        res.json(doc);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
