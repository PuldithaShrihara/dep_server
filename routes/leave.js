const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const { LeaveType, LeaveBalance, LeaveRequest } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess, requireWriteAccess } = require('../middleware/auth');
const { canAccessHrArea, isDepartmentHeadRole, isAdminRole } = require('../utils/roles');
const { calculateWorkingLeaveDays } = require('../services/hrmsWorkflowService');
const { createNotification } = require('../services/notificationService');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware);

router.get('/types', async (req, res, next) => {
    try {
        const types = await LeaveType.find({ isActive: true }).sort({ name: 1 }).lean();
        res.json({ types });
    } catch (err) {
        next(err);
    }
});

router.post('/types', requireHrAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.name || !b.code) return res.status(400).json({ message: 'Leave type name and code are required' });
        const doc = await LeaveType.create({
            organizationId: req.user.organizationId || null,
            name: String(b.name).trim(),
            code: String(b.code).trim().toUpperCase(),
            annualEntitlement: Number(b.annualEntitlement ?? 14),
            carryForwardAllowed: Boolean(b.carryForwardAllowed),
            maxCarryForwardDays: Number(b.maxCarryForwardDays ?? 0),
            accrualRule: b.accrualRule || 'Annual Upfront',
            allowHalfDay: b.allowHalfDay !== false,
            isPaid: b.isPaid !== false,
            requiresDocument: Boolean(b.requiresDocument)
        });
        res.status(201).json(doc);
    } catch (err) {
        next(err);
    }
});

router.get('/balances', async (req, res, next) => {
    try {
        const year = Number(req.query.year) || new Date().getFullYear();
        const filter = { year };
        if (!canAccessHrArea(req.user)) {
            if (!req.user.employeeId) return res.json({ balances: [] });
            filter.employeeId = req.user.employeeId;
        } else if (req.query.employeeId && mongoose.isValidObjectId(req.query.employeeId)) {
            filter.employeeId = req.query.employeeId;
        }

        const balances = await LeaveBalance.find(filter)
            .populate('employeeId', 'fullName employeeCode department departmentName')
            .populate('leaveTypeId', 'name code isPaid')
            .lean();
        res.json({
            balances: balances.map((b) => ({
                ...b,
                remaining: Math.max(0, (b.entitled || 0) + (b.carriedForward || 0) - (b.used || 0) - (b.pending || 0))
            }))
        });
    } catch (err) {
        next(err);
    }
});

router.post('/balances/adjust', requireHrAccess, async (req, res, next) => {
    try {
        const { employeeId, leaveTypeId, year, delta, reason } = req.body || {};
        if (!mongoose.isValidObjectId(employeeId) || !mongoose.isValidObjectId(leaveTypeId)) {
            return res.status(400).json({ message: 'Valid employeeId and leaveTypeId are required' });
        }
        const adj = Number(delta);
        if (!Number.isFinite(adj) || adj === 0) return res.status(400).json({ message: 'Non-zero adjustment delta required' });

        const y = Number(year) || new Date().getFullYear();
        const lt = await LeaveType.findById(leaveTypeId).lean();
        const bal = await LeaveBalance.findOneAndUpdate(
            { employeeId, leaveTypeId, year: y },
            {
                $setOnInsert: { entitled: lt?.annualEntitlement ?? 0, carriedForward: 0, used: 0, pending: 0 },
                $inc: { entitled: adj },
                $push: { adjustments: { delta: adj, reason: String(reason || 'Authorized HR adjustment'), actorName: req.user.fullName || req.user.username } }
            },
            { upsert: true, returnDocument: 'after' }
        );
        res.json(bal);
    } catch (err) {
        next(err);
    }
});

router.get('/requests', async (req, res, next) => {
    try {
        const { status, department, employeeId } = req.query;
        const filter = {};
        if (status && status !== 'all') filter.status = status;

        if (canAccessHrArea(req.user)) {
            if (department && department !== 'all') filter.departmentName = department;
            if (employeeId && mongoose.isValidObjectId(employeeId)) filter.employeeId = employeeId;
        } else if (isDepartmentHeadRole(req.user.role) && req.user.department) {
            filter.departmentName = req.user.department;
        } else if (req.user.employeeId) {
            filter.employeeId = req.user.employeeId;
        } else {
            return res.json({ requests: [] });
        }

        const requests = await LeaveRequest.find(filter)
            .populate('employeeId', 'fullName employeeCode department departmentName designation')
            .populate('leaveTypeId', 'name code isPaid')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ requests });
    } catch (err) {
        next(err);
    }
});

router.post('/requests', async (req, res, next) => {
    try {
        const b = req.body || {};
        const empId = canAccessHrArea(req.user) && b.employeeId ? b.employeeId : req.user.employeeId;
        if (!empId || !mongoose.isValidObjectId(empId)) {
            return res.status(400).json({ message: 'Valid linked employee record is required to apply for leave' });
        }
        if (!mongoose.isValidObjectId(b.leaveTypeId)) return res.status(400).json({ message: 'Valid leaveTypeId is required' });
        if (!b.startDate || !b.endDate || !b.reason) {
            return res.status(400).json({ message: 'Start date, end date, and reason are required' });
        }

        const [employee, leaveType] = await Promise.all([
            Employee.findById(empId).lean(),
            LeaveType.findById(b.leaveTypeId).lean()
        ]);
        if (!employee) return res.status(404).json({ message: 'Employee not found' });
        if (!leaveType) return res.status(404).json({ message: 'Leave type not found' });

        // Prevent overlapping approved/pending requests
        const conflict = await LeaveRequest.findOne({
            employeeId: empId,
            status: { $in: ['Pending', 'Approved'] },
            startDate: { $lte: b.endDate },
            endDate: { $gte: b.startDate }
        }).lean();
        if (conflict) {
            return res.status(409).json({ message: 'Conflicting leave request already exists for the selected dates' });
        }

        const days = await calculateWorkingLeaveDays(b.startDate, b.endDate, Boolean(b.isHalfDay));
        if (days <= 0) {
            return res.status(400).json({ message: 'Selected date range contains zero working days' });
        }

        const year = Number(String(b.startDate).slice(0, 4)) || new Date().getFullYear();
        let bal = await LeaveBalance.findOne({ employeeId: empId, leaveTypeId: leaveType._id, year });
        if (!bal) {
            bal = await LeaveBalance.create({
                employeeId: empId,
                leaveTypeId: leaveType._id,
                year,
                entitled: leaveType.annualEntitlement
            });
        }
        const available = (bal.entitled || 0) + (bal.carriedForward || 0) - (bal.used || 0) - (bal.pending || 0);
        if (leaveType.isPaid && available < days) {
            return res.status(400).json({ message: `Insufficient ${leaveType.name} balance (${available} day(s) available, ${days} requested)` });
        }

        const requestDoc = await LeaveRequest.create({
            organizationId: employee.organizationId || null,
            employeeId: empId,
            departmentName: employee.department || employee.departmentName || '',
            leaveTypeId: leaveType._id,
            leaveTypeName: leaveType.name,
            startDate: b.startDate,
            endDate: b.endDate,
            isHalfDay: Boolean(b.isHalfDay),
            halfDaySession: b.isHalfDay ? (b.halfDaySession || 'Morning') : '',
            days,
            reason: String(b.reason).trim(),
            supportingFileId: b.supportingFileId && mongoose.isValidObjectId(b.supportingFileId) ? b.supportingFileId : null,
            status: 'Pending',
            approvalHistory: [{ action: 'SUBMITTED', actorName: req.user.fullName || req.user.username, comment: b.reason }]
        });

        bal.pending = (bal.pending || 0) + days;
        await bal.save();

        res.status(201).json(requestDoc);
    } catch (err) {
        next(err);
    }
});

router.patch('/requests/:id/decision', requireWriteAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid request id' });
        const { decision, comment = '' } = req.body || {};
        if (!['Approved', 'Rejected', 'Clarification Requested', 'Cancelled'].includes(decision)) {
            return res.status(400).json({ message: 'Invalid leave decision' });
        }

        const reqDoc = await LeaveRequest.findById(req.params.id);
        if (!reqDoc) return res.status(404).json({ message: 'Leave request not found' });

        const isSelf = req.user.employeeId && String(req.user.employeeId) === String(reqDoc.employeeId);
        const canApprove = canAccessHrArea(req.user) || isAdminRole(req.user.role) ||
            (isDepartmentHeadRole(req.user.role) && req.user.department === reqDoc.departmentName);

        if (decision === 'Cancelled') {
            if (!isSelf && !canApprove) return res.status(403).json({ message: 'Not authorized to cancel this request' });
        } else if (!canApprove) {
            return res.status(403).json({ message: 'Manager or HR approval permission required' });
        }

        const prevStatus = reqDoc.status;
        const year = Number(String(reqDoc.startDate).slice(0, 4)) || new Date().getFullYear();
        const bal = await LeaveBalance.findOne({ employeeId: reqDoc.employeeId, leaveTypeId: reqDoc.leaveTypeId, year });

        if (bal) {
            if (prevStatus === 'Pending') {
                bal.pending = Math.max(0, (bal.pending || 0) - reqDoc.days);
            } else if (prevStatus === 'Approved' && decision === 'Cancelled') {
                bal.used = Math.max(0, (bal.used || 0) - reqDoc.days);
            }
            if (decision === 'Approved' && prevStatus !== 'Approved') {
                bal.used = (bal.used || 0) + reqDoc.days;
            }
            await bal.save();
        }

        reqDoc.status = decision;
        reqDoc.approverId = req.user.id;
        reqDoc.approverName = req.user.fullName || req.user.username;
        reqDoc.approverComment = String(comment);
        reqDoc.approvalHistory.push({ action: decision.toUpperCase(), actorName: reqDoc.approverName, comment });
        await reqDoc.save();

        // Notify employee if they have a linked User account
        const emp = await Employee.findById(reqDoc.employeeId).select('userId fullName').lean();
        if (emp?.userId) {
            await createNotification({
                recipientUserId: emp.userId,
                category: 'leave',
                title: `Leave Request ${decision}`,
                message: `Your ${reqDoc.leaveTypeName} (${reqDoc.startDate} to ${reqDoc.endDate}) was marked ${decision}.`,
                link: '/hrms/leave'
            }).catch(() => {});
        }

        await recordAudit({
            req,
            action: `LEAVE_${decision.toUpperCase().replace(/\s+/g, '_')}`,
            module: 'leave',
            resourceType: 'LeaveRequest',
            resourceId: reqDoc._id,
            summary: `Leave request ${decision} for ${emp?.fullName || reqDoc.employeeId}`
        });

        res.json(reqDoc);
    } catch (err) {
        next(err);
    }
});

function calculateLeaveDays(startDate, endDate, isHalfDay = false) {
    if (isHalfDay) return 0.5;
    const s = new Date(`${startDate}T00:00:00Z`);
    const e = new Date(`${endDate}T00:00:00Z`);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return null;
    return Math.floor((e.getTime() - s.getTime()) / 86400000) + 1;
}

module.exports = router;
module.exports.calculateLeaveDays = calculateLeaveDays;
