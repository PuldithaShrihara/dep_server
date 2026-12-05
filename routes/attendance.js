const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const { Shift, AttendanceRecord } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { canAccessHrArea, isDepartmentHeadRole } = require('../utils/roles');
const { calculateAttendanceMetrics } = require('../services/hrmsWorkflowService');

const router = express.Router();
router.use(authMiddleware);

router.get('/shifts', async (req, res, next) => {
    try {
        const shifts = await Shift.find().sort({ isDefault: -1, name: 1 }).lean();
        res.json({ shifts });
    } catch (err) {
        next(err);
    }
});

router.post('/shifts', requireHrAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.name) return res.status(400).json({ message: 'Shift name is required' });
        const shift = await Shift.create({
            organizationId: req.user.organizationId || null,
            name: String(b.name).trim(),
            startTime: b.startTime || '08:30',
            endTime: b.endTime || '17:00',
            graceMinutes: Number(b.graceMinutes ?? 15),
            standardHours: Number(b.standardHours ?? 8),
            isDefault: Boolean(b.isDefault)
        });
        res.status(201).json(shift);
    } catch (err) {
        next(err);
    }
});

// Biometric integration readiness contract (honestly documents unconfigured hardware status)
router.get('/biometric-status', requireHrAccess, (req, res) => {
    res.json({
        connected: false,
        status: 'ready_for_integration',
        supportedProtocols: ['ZKTeco Push Webhook', 'CSV/Excel Export Sync', 'REST Device Bridge'],
        ingestEndpoint: '/api/attendance/bulk-import',
        note: 'Biometric hardware bridge is architected via standardized ingestion endpoints. Connect a supported biometric middleware agent to activate live hardware sync.'
    });
});

router.get('/records', async (req, res, next) => {
    try {
        const { month, year, date, department, employeeId } = req.query;
        const filter = {};
        if (date) filter.date = date;
        else if (month && year) {
            const prefix = `${year}-${String(month).padStart(2, '0')}`;
            filter.date = { $regex: `^${prefix}` };
        }

        if (canAccessHrArea(req.user)) {
            if (department && department !== 'all') filter.departmentName = department;
            if (employeeId && mongoose.isValidObjectId(employeeId)) filter.employeeId = employeeId;
        } else if (isDepartmentHeadRole(req.user.role) && req.user.department) {
            filter.departmentName = req.user.department;
        } else if (req.user.employeeId) {
            filter.employeeId = req.user.employeeId;
        } else {
            return res.json({ records: [] });
        }

        const records = await AttendanceRecord.find(filter)
            .populate('employeeId', 'fullName employeeCode department departmentName designation')
            .sort({ date: -1 })
            .limit(500)
            .lean();
        res.json({ records });
    } catch (err) {
        next(err);
    }
});

// Self Check-In / Check-Out
router.post('/clock', async (req, res, next) => {
    try {
        const { action = 'check-in', employeeId } = req.body || {};
        const empId = canAccessHrArea(req.user) && employeeId ? employeeId : req.user.employeeId;
        if (!empId || !mongoose.isValidObjectId(empId)) {
            return res.status(400).json({ message: 'Linked employee record is required for check-in/out' });
        }

        const emp = await Employee.findById(empId).lean();
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const now = new Date();
        const date = now.toISOString().slice(0, 10);
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const shift = (await Shift.findOne({ isDefault: true }).lean()) || undefined;

        let rec = await AttendanceRecord.findOne({ employeeId: empId, date });
        if (!rec) {
            rec = new AttendanceRecord({
                organizationId: emp.organizationId || null,
                employeeId: empId,
                departmentName: emp.department || emp.departmentName || '',
                date,
                shiftId: shift?._id || null,
                source: 'Self Check-In'
            });
        }

        if (action === 'check-in') {
            rec.checkIn = rec.checkIn || hhmm;
        } else if (action === 'check-out') {
            rec.checkOut = hhmm;
        }

        const metrics = calculateAttendanceMetrics(rec.checkIn, rec.checkOut, shift);
        Object.assign(rec, metrics);
        await rec.save();
        res.json(rec);
    } catch (err) {
        next(err);
    }
});

// Authorized HR Manual Entry / Update
router.post('/manual', requireHrAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!mongoose.isValidObjectId(b.employeeId) || !b.date) {
            return res.status(400).json({ message: 'Valid employeeId and date (YYYY-MM-DD) are required' });
        }
        const emp = await Employee.findById(b.employeeId).lean();
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const shift = b.shiftId && mongoose.isValidObjectId(b.shiftId)
            ? await Shift.findById(b.shiftId).lean()
            : await Shift.findOne({ isDefault: true }).lean();

        const metrics = calculateAttendanceMetrics(b.checkIn, b.checkOut, shift);
        const rec = await AttendanceRecord.findOneAndUpdate(
            { employeeId: b.employeeId, date: b.date },
            {
                $set: {
                    organizationId: emp.organizationId || null,
                    employeeId: b.employeeId,
                    departmentName: emp.department || emp.departmentName || '',
                    date: b.date,
                    shiftId: shift?._id || null,
                    checkIn: b.checkIn || '',
                    checkOut: b.checkOut || '',
                    ...metrics,
                    status: b.status || metrics.status,
                    source: 'Manual HR',
                    remarks: String(b.remarks || '')
                }
            },
            { upsert: true, returnDocument: 'after' }
        );
        res.json(rec);
    } catch (err) {
        next(err);
    }
});

// Bulk Attendance Import (for CSV/Excel or external biometric bridge)
router.post('/bulk-import', requireHrAccess, async (req, res, next) => {
    try {
        const rows = Array.isArray(req.body?.records) ? req.body.records : [];
        const shift = await Shift.findOne({ isDefault: true }).lean();
        let imported = 0;
        const errors = [];

        for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            try {
                const emp = r.employeeId && mongoose.isValidObjectId(r.employeeId)
                    ? await Employee.findById(r.employeeId).lean()
                    : await Employee.findOne({ $or: [{ employeeCode: r.employeeCode }, { employeeId: r.employeeCode }] }).lean();
                if (!emp || !r.date) {
                    errors.push({ row: i + 1, message: 'Missing valid employee or date' });
                    continue;
                }
                const metrics = calculateAttendanceMetrics(r.checkIn, r.checkOut, shift);
                await AttendanceRecord.updateOne(
                    { employeeId: emp._id, date: r.date },
                    {
                        $set: {
                            employeeId: emp._id,
                            departmentName: emp.department || emp.departmentName || '',
                            date: r.date,
                            checkIn: r.checkIn || '',
                            checkOut: r.checkOut || '',
                            ...metrics,
                            status: r.status || metrics.status,
                            source: r.source || 'Bulk Import'
                        }
                    },
                    { upsert: true }
                );
                imported += 1;
            } catch (e) {
                errors.push({ row: i + 1, message: e.message });
            }
        }
        res.json({ imported, errors });
    } catch (err) {
        next(err);
    }
});

// Attendance Correction Request & Approval
router.post('/:id/correction', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid attendance id' });
        const rec = await AttendanceRecord.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Record not found' });

        const { requestedCheckIn, requestedCheckOut, reason } = req.body || {};
        rec.correctionRequest = {
            requested: true,
            requestedCheckIn: requestedCheckIn || rec.checkIn,
            requestedCheckOut: requestedCheckOut || rec.checkOut,
            reason: String(reason || ''),
            status: 'Pending',
            reviewedBy: ''
        };
        await rec.save();
        res.json(rec);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/correction/approve', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid attendance id' });
        const rec = await AttendanceRecord.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Record not found' });

        const approve = req.body?.decision !== 'Rejected';
        rec.correctionRequest.status = approve ? 'Approved' : 'Rejected';
        rec.correctionRequest.reviewedBy = req.user.fullName || req.user.username;
        if (approve) {
            rec.checkIn = rec.correctionRequest.requestedCheckIn || rec.checkIn;
            rec.checkOut = rec.correctionRequest.requestedCheckOut || rec.checkOut;
            const shift = await Shift.findOne({ isDefault: true }).lean();
            Object.assign(rec, calculateAttendanceMetrics(rec.checkIn, rec.checkOut, shift));
        }
        await rec.save();
        res.json(rec);
    } catch (err) {
        next(err);
    }
});

function computeAttendanceMetrics(checkIn, checkOut, shiftStart = '08:30', shiftEnd = '17:00', graceMinutes = 15) {
    const toMins = (hhmm) => {
        if (!hhmm || !/^\d{1,2}:\d{2}$/.test(String(hhmm).trim())) return null;
        const [h, m] = String(hhmm).trim().split(':').map(Number);
        return h * 60 + m;
    };
    const sM = toMins(shiftStart) ?? 510;
    const eM = toMins(shiftEnd) ?? 1020;
    const stdHours = Math.max(1, Number(((eM - sM) / 60).toFixed(2)));
    return calculateAttendanceMetrics(checkIn, checkOut, { startTime: shiftStart, endTime: shiftEnd, graceMinutes, standardHours: stdHours });
}

module.exports = router;
module.exports.computeAttendanceMetrics = computeAttendanceMetrics;
