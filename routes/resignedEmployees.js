const express = require('express');
const mongoose = require('mongoose');
const ResignedEmployeeEntry = require('../models/ResignedEmployeeEntry');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

// Security fix (Phase 1.5): enforce HR/Admin confidentiality on all resigned employee routes!
router.use(authMiddleware);
router.use(requireHrAccess);

const ALLOWED_TASK_STATUSES = ['Pending', 'In Progress', 'Completed', 'N/A'];

function parseMonthYear(source) {
    const month = parseInt(source?.month, 10);
    const year = parseInt(source?.year, 10);
    if (!Number.isFinite(month) || month < 1 || month > 12) return { error: 'Invalid or missing month (1-12)' };
    if (!Number.isFinite(year) || year < 2000 || year > 2100) return { error: 'Invalid or missing year' };
    return { month, year };
}

function sanitizeTasks(tasks = {}) {
    const keys = [
        'exitInterview',
        'resignationLetter',
        'acceptanceLetter',
        'serviceLetter',
        'clearanceForm',
        'documentHandover'
    ];
    const out = {};
    for (const k of keys) {
        const val = String(tasks?.[k] || 'Pending').trim();
        out[k] = ALLOWED_TASK_STATUSES.includes(val) ? val : 'Pending';
    }
    return out;
}

// Get all active entries for a specific month/year
router.get('/entries', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req.query);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const entries = await ResignedEmployeeEntry.find({
            month: parsed.month,
            year: parsed.year,
            isArchived: { $ne: true }
        }).sort({ createdAt: 1 }).lean();

        res.json(entries);
    } catch (err) {
        next(err);
    }
});

// Create or update an entry safely (no mass assignment)
router.post('/entry', async (req, res, next) => {
    try {
        const { month, year, entry } = req.body || {};
        const parsed = parseMonthYear({ month, year });
        if (parsed.error) return res.status(400).json({ message: parsed.error });
        if (!entry || typeof entry !== 'object') {
            return res.status(400).json({ message: 'Entry payload is required' });
        }

        const fullName = String(entry.fullName || '').trim();
        if (!fullName) return res.status(400).json({ message: 'Employee full name is required' });

        const safeData = {
            organizationId: req.user.organizationId || null,
            month: parsed.month,
            year: parsed.year,
            fullName,
            department: String(entry.department || '').trim(),
            tasks: sanitizeTasks(entry.tasks),
            observedById: entry.observedById && mongoose.Types.ObjectId.isValid(entry.observedById)
                ? entry.observedById
                : null,
            observedByName: String(entry.observedByName || '').trim(),
            remarks: String(entry.remarks || '').trim(),
            completed: Boolean(entry.completed),
            employeeId: entry.employeeId && mongoose.Types.ObjectId.isValid(entry.employeeId)
                ? entry.employeeId
                : null,
            updatedBy: req.user.id,
            isArchived: false
        };

        const rawId = entry._id || entry.id;
        let savedEntry;
        if (rawId && mongoose.Types.ObjectId.isValid(rawId)) {
            savedEntry = await ResignedEmployeeEntry.findByIdAndUpdate(
                rawId,
                { $set: safeData },
                { new: true, runValidators: true }
            );
            if (!savedEntry) return res.status(404).json({ message: 'Entry not found' });
        } else {
            savedEntry = await ResignedEmployeeEntry.create(safeData);
        }

        await recordAudit({
            req,
            action: rawId ? 'RESIGNED_ENTRY_UPDATED' : 'RESIGNED_ENTRY_CREATED',
            module: 'offboarding',
            resourceType: 'ResignedEmployeeEntry',
            resourceId: savedEntry._id,
            summary: `Saved resigned employee clearance record for ${savedEntry.fullName}`
        });

        res.json({ entry: savedEntry });
    } catch (err) {
        next(err);
    }
});

// Soft-archive an entry (preserves historical data)
router.delete('/entry/:id', async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid entry id' });
        }
        const entry = await ResignedEmployeeEntry.findByIdAndUpdate(
            id,
            { $set: { isArchived: true, updatedBy: req.user.id } },
            { new: true }
        );
        if (!entry) return res.status(404).json({ message: 'Entry not found' });

        await recordAudit({
            req,
            action: 'RESIGNED_ENTRY_ARCHIVED',
            module: 'offboarding',
            resourceType: 'ResignedEmployeeEntry',
            resourceId: id,
            summary: `Archived resigned employee entry for ${entry.fullName}`
        });

        res.json({ message: 'Entry archived' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
