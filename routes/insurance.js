const express = require('express');
const mongoose = require('mongoose');
const HrMember = require('../models/HrMember');
const InsuranceEntry = require('../models/InsuranceEntry');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { isValidDateInput } = require('../middleware/security');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

router.use(authMiddleware);
router.use(requireHrAccess);

function parseMonthYear(req) {
    const month = parseInt(req.query.month, 10);
    const year = parseInt(req.query.year, 10);
    if (!Number.isFinite(month) || month < 1 || month > 12) return { error: 'Invalid or missing month (1-12)' };
    if (!Number.isFinite(year) || year < 2000 || year > 2100) return { error: 'Invalid or missing year' };
    return { month, year };
}

router.get('/entries', async (req, res, next) => {
    try {
        const { error, month, year } = parseMonthYear(req);
        if (error) return res.status(400).json({ message: error });

        const namespace = String(req.query.namespace || '').trim();
        if (!namespace) return res.status(400).json({ message: 'Missing namespace' });

        const rows = await InsuranceEntry.find({
            namespace,
            month,
            year,
            isArchived: { $ne: true }
        }).lean();

        const entriesByTab = {};
        for (const r of rows) {
            const key = r.categoryKey;
            if (!entriesByTab[key]) entriesByTab[key] = [];
            entriesByTab[key].push({
                id: String(r._id),
                employeeId: r.employeeId ? String(r.employeeId) : null,
                fullName: r.fullName,
                email: r.email || '',
                phone: r.phone || '',
                department: r.department || '',
                status: r.status || 'In Progress',
                assignedDate: r.assignedDate || '',
                observedById: r.observedById ? String(r.observedById) : '',
                observedByName: r.observedByName || '',
                remarks: r.remarks || '',
                completed: Boolean(r.completed),
                completedDate: r.completedDate || ''
            });
        }

        res.json({ entriesByTab });
    } catch (err) {
        next(err);
    }
});

router.post('/entry', async (req, res, next) => {
    try {
        const body = req.body || {};
        const month = Number(body.month ?? req.query.month);
        const year = Number(body.year ?? req.query.year);
        if (!Number.isFinite(month) || month < 1 || month > 12) return res.status(400).json({ message: 'Invalid or missing month (1-12)' });
        if (!Number.isFinite(year) || year < 2000 || year > 2100) return res.status(400).json({ message: 'Invalid or missing year' });

        const namespace = String(body.namespace || '').trim();
        const categoryKey = String(body.categoryKey || '').trim();
        if (!namespace) return res.status(400).json({ message: 'Missing namespace' });
        if (!categoryKey) return res.status(400).json({ message: 'Missing categoryKey' });

        const payload = body.entry || {};
        const payloadId = payload.id ? String(payload.id) : null;
        const entryId = payloadId && mongoose.Types.ObjectId.isValid(payloadId) ? payloadId : null;

        let observedById = null;
        let observedByName = String(payload.observedByName || '').trim();
        if (payload.observedById && mongoose.Types.ObjectId.isValid(payload.observedById)) {
            observedById = payload.observedById;
            if (!observedByName) {
                const m = await HrMember.findById(observedById).lean();
                observedByName = m?.name || '';
            }
        }

        const assignedDate = String(payload.assignedDate || '').trim();
        const completed = Boolean(payload.completed);
        const completedDate = completed ? String(payload.completedDate || '').trim() : '';

        if (!isValidDateInput(assignedDate)) return res.status(400).json({ message: 'Invalid assignedDate' });
        if (completedDate && !isValidDateInput(completedDate)) return res.status(400).json({ message: 'Invalid completedDate' });

        const data = {
            organizationId: req.user.organizationId || null,
            employeeId: payload.employeeId && mongoose.Types.ObjectId.isValid(payload.employeeId) ? payload.employeeId : null,
            namespace,
            categoryKey,
            month,
            year,
            fullName: String(payload.fullName || '').trim(),
            email: String(payload.email || '').trim(),
            phone: String(payload.phone || '').trim(),
            department: String(payload.department || '').trim(),
            status: String(payload.status || 'In Progress').trim(),
            assignedDate,
            observedById,
            observedByName,
            remarks: String(payload.remarks || '').trim(),
            completed,
            completedDate,
            updatedBy: req.user.id,
            isArchived: false
        };

        if (!data.fullName) return res.status(400).json({ message: 'Name is required' });
        if (!data.assignedDate) return res.status(400).json({ message: 'Assigned date is required' });
        if (!data.status) return res.status(400).json({ message: 'Status is required' });

        let saved;
        if (entryId) {
            saved = await InsuranceEntry.findByIdAndUpdate(
                entryId,
                { $set: data },
                { new: true, runValidators: true }
            ).lean();
            if (!saved) return res.status(404).json({ message: 'Insurance entry not found' });
        } else {
            const created = await InsuranceEntry.create(data);
            saved = created.toObject ? created.toObject() : created;
        }

        await recordAudit({
            req,
            action: entryId ? 'INSURANCE_ENTRY_UPDATED' : 'INSURANCE_ENTRY_CREATED',
            module: 'insurance',
            resourceType: 'InsuranceEntry',
            resourceId: saved._id,
            summary: `Saved ${namespace}/${categoryKey} insurance entry for ${saved.fullName}`
        });

        res.json({
            ok: true,
            entry: {
                id: String(saved._id),
                employeeId: saved.employeeId ? String(saved.employeeId) : null,
                fullName: saved.fullName,
                email: saved.email || '',
                phone: saved.phone || '',
                department: saved.department || '',
                status: saved.status || 'In Progress',
                assignedDate: saved.assignedDate || '',
                observedById: saved.observedById ? String(saved.observedById) : '',
                observedByName: saved.observedByName || '',
                remarks: saved.remarks || '',
                completed: Boolean(saved.completed),
                completedDate: saved.completedDate || ''
            }
        });
    } catch (err) {
        next(err);
    }
});

router.delete('/entry/:id', async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ message: 'Invalid id' });

        const doc = await InsuranceEntry.findByIdAndUpdate(
            id,
            { $set: { isArchived: true, updatedBy: req.user.id } },
            { new: true }
        );
        if (!doc) return res.status(404).json({ message: 'Insurance entry not found' });

        await recordAudit({
            req,
            action: 'INSURANCE_ENTRY_ARCHIVED',
            module: 'insurance',
            resourceType: 'InsuranceEntry',
            resourceId: id,
            summary: `Archived insurance entry for ${doc.fullName}`
        });

        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
