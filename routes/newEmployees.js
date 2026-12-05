const express = require('express');
const mongoose = require('mongoose');
const NewEmployeeEntry = require('../models/NewEmployeeEntry');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { isValidDateInput } = require('../middleware/security');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

router.use(authMiddleware);
router.use(requireHrAccess);

function parseMonthYear(req) {
    const month = parseInt(req.query.month ?? req.body?.month, 10);
    const year = parseInt(req.query.year ?? req.body?.year, 10);
    if (!Number.isFinite(month) || month < 1 || month > 12) return { error: 'Invalid or missing month (1-12)' };
    if (!Number.isFinite(year) || year < 2000 || year > 2100) return { error: 'Invalid or missing year' };
    return { month, year };
}

function formatEntry(d) {
    return {
        id: String(d._id),
        employeeId: d.employeeId ? String(d.employeeId) : null,
        month: d.month,
        year: d.year,
        fullName: d.fullName || '',
        nameWithInitial: d.nameWithInitial || '',
        nic: d.nic || '',
        dob: d.dob || '',
        department: d.department || '',
        contactNo: d.contactNo || '',
        remarks: d.remarks || '',
        sortOrder: d.sortOrder || 0,
        version: d.__v || 0,
        updatedAt: d.updatedAt
    };
}

function sanitizeEntryPayload(e, month, year, index, user) {
    return {
        organizationId: user?.organizationId || null,
        month,
        year,
        fullName: String(e?.fullName || '').trim(),
        nameWithInitial: String(e?.nameWithInitial || '').trim(),
        nic: String(e?.nic || '').trim().toUpperCase(),
        dob: String(e?.dob || '').trim(),
        department: String(e?.department || '').trim(),
        contactNo: String(e?.contactNo || '').trim(),
        remarks: String(e?.remarks || '').trim(),
        sortOrder: Number.isFinite(Number(e?.sortOrder)) ? Number(e.sortOrder) : index,
        updatedBy: user?.id || null,
        isArchived: false
    };
}

router.get('/', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const docs = await NewEmployeeEntry.find({
            month: parsed.month,
            year: parsed.year,
            isArchived: { $ne: true }
        })
            .sort({ sortOrder: 1, createdAt: 1 })
            .lean();

        return res.json({ entries: docs.map(formatEntry) });
    } catch (err) {
        next(err);
    }
});

// Create a single new employee sheet record safely (Phase 1.4)
router.post('/', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const data = sanitizeEntryPayload(req.body, parsed.month, parsed.year, 0, req.user);
        if (!data.fullName && !data.nic) {
            return res.status(400).json({ message: 'Full name or NIC is required' });
        }
        if (data.dob && !isValidDateInput(data.dob)) {
            return res.status(400).json({ message: 'Invalid date of birth format' });
        }

        if (data.nic) {
            const dup = await NewEmployeeEntry.findOne({
                month: parsed.month,
                year: parsed.year,
                nic: data.nic,
                isArchived: { $ne: true }
            }).lean();
            if (dup) {
                return res.status(409).json({ message: `Duplicate NIC ${data.nic} already exists for this month` });
            }
        }

        const doc = await NewEmployeeEntry.create(data);
        await recordAudit({
            req,
            action: 'NEW_EMPLOYEE_ENTRY_CREATED',
            module: 'employees',
            resourceType: 'NewEmployeeEntry',
            resourceId: doc._id,
            summary: `Added new employee sheet row for ${doc.fullName || doc.nic}`
        });

        res.status(201).json({ entry: formatEntry(doc) });
    } catch (err) {
        next(err);
    }
});

// Update a single record safely with optional optimistic concurrency check
router.patch('/:id', async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid id' });

        const doc = await NewEmployeeEntry.findById(id);
        if (!doc || doc.isArchived) return res.status(404).json({ message: 'Record not found' });

        if (req.body?.version !== undefined && Number(req.body.version) !== doc.__v) {
            return res.status(409).json({
                message: 'Conflict: This record was modified by another user. Please refresh and retry.'
            });
        }

        const allowed = ['fullName', 'nameWithInitial', 'nic', 'dob', 'department', 'contactNo', 'remarks', 'sortOrder'];
        for (const field of allowed) {
            if (req.body?.[field] !== undefined) {
                if (field === 'dob' && req.body[field] && !isValidDateInput(req.body[field])) {
                    return res.status(400).json({ message: 'Invalid date of birth format' });
                }
                doc[field] = field === 'sortOrder'
                    ? Number(req.body[field])
                    : field === 'nic'
                        ? String(req.body[field]).trim().toUpperCase()
                        : String(req.body[field]).trim();
            }
        }
        doc.updatedBy = req.user.id;
        await doc.save();

        res.json({ entry: formatEntry(doc) });
    } catch (err) {
        next(err);
    }
});

/**
 * Safe non-destructive bulk upsert for the New Employee Sheet (Phase 1.4).
 * REPLACES the unsafe deleteMany + insertMany pattern:
 * - Never wipes existing month records before saving!
 * - Updates existing records by valid ObjectId; creates new records for unsaved rows.
 * - Detects duplicate NICs in the payload before mutating the database.
 * - Unrelated records are never overwritten or deleted implicitly.
 */
router.post('/save', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];

        // 1. Pre-validate all rows BEFORE touching the database
        const seenNics = new Set();
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const nic = String(e?.nic || '').trim().toUpperCase();
            if (nic) {
                if (seenNics.has(nic)) {
                    return res.status(409).json({ message: `Duplicate NIC "${nic}" found in submitted entries` });
                }
                seenNics.add(nic);
            }
            if (e?.dob && !isValidDateInput(e.dob)) {
                return res.status(400).json({ message: `Row ${i + 1}: Invalid date of birth` });
            }
        }

        // 2. Safely upsert each row individually (never deleteMany!)
        const savedIds = [];
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const payload = sanitizeEntryPayload(e, parsed.month, parsed.year, i, req.user);
            if (!payload.fullName && !payload.nic) continue;

            const existingId = e?.id || e?._id;
            if (existingId && mongoose.isValidObjectId(existingId)) {
                const updated = await NewEmployeeEntry.findOneAndUpdate(
                    { _id: existingId, month: parsed.month, year: parsed.year },
                    { $set: payload },
                    { new: true }
                );
                if (updated) {
                    savedIds.push(updated._id);
                    continue;
                }
            }

            // If NIC already exists for this month, update that row instead of creating a duplicate
            if (payload.nic) {
                const byNic = await NewEmployeeEntry.findOneAndUpdate(
                    { month: parsed.month, year: parsed.year, nic: payload.nic, isArchived: { $ne: true } },
                    { $set: payload },
                    { new: true }
                );
                if (byNic) {
                    savedIds.push(byNic._id);
                    continue;
                }
            }

            const created = await NewEmployeeEntry.create(payload);
            savedIds.push(created._id);
        }

        await recordAudit({
            req,
            action: 'NEW_EMPLOYEE_SHEET_SAVED',
            module: 'employees',
            resourceType: 'NewEmployeeEntry',
            summary: `Safely upserted ${savedIds.length} new employee record(s) for ${parsed.month}/${parsed.year}`
        });

        const docs = await NewEmployeeEntry.find({
            month: parsed.month,
            year: parsed.year,
            isArchived: { $ne: true }
        })
            .sort({ sortOrder: 1, createdAt: 1 })
            .lean();

        return res.json({ entries: docs.map(formatEntry) });
    } catch (err) {
        next(err);
    }
});

// Soft-archive deletion to preserve historical business records
router.delete('/:id', async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid id' });

        const doc = await NewEmployeeEntry.findByIdAndUpdate(
            id,
            { $set: { isArchived: true, updatedBy: req.user.id } },
            { new: true }
        );
        if (!doc) return res.status(404).json({ message: 'Record not found' });

        await recordAudit({
            req,
            action: 'NEW_EMPLOYEE_ENTRY_ARCHIVED',
            module: 'employees',
            resourceType: 'NewEmployeeEntry',
            resourceId: id,
            summary: `Archived new employee sheet row for ${doc.fullName || doc.nic}`
        });

        return res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
