const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const Task = require('../models/Task');
const FileAsset = require('../models/FileAsset');
const Notification = require('../models/Notification');
const {
    LeaveBalance,
    LeaveRequest,
    AttendanceRecord,
    TrainingProgram,
    PerformanceReview,
    Announcement,
    HrRequest
} = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// 5.14 Employee Self-Service Overview (STRICTLY scoped to req.user & req.user.employeeId — never leaks confidential HR data)
router.get('/me', async (req, res, next) => {
    try {
        let employee = null;
        if (req.user.employeeId && mongoose.isValidObjectId(req.user.employeeId)) {
            employee = await Employee.findById(req.user.employeeId)
                .select('-remarks')
                .populate('reportingManagerId', 'fullName designation email')
                .lean();
        } else if (req.user.email) {
            employee = await Employee.findOne({ email: req.user.email.toLowerCase(), isArchived: { $ne: true } })
                .select('-remarks')
                .lean();
        }

        const empId = employee?._id || null;
        const year = new Date().getFullYear();

        const [
            tasks,
            leaveBalances,
            leaveRequests,
            attendance,
            documents,
            trainings,
            reviews,
            announcements,
            hrRequests,
            unreadNotifications
        ] = await Promise.all([
            Task.find({
                isArchived: { $ne: true },
                $or: [
                    ...(empId ? [{ assignedEmployeeIds: empId }] : []),
                    { assignedUserIds: req.user.id }
                ]
            }).sort({ dueDate: 1 }).limit(30).lean(),
            empId ? LeaveBalance.find({ employeeId: empId, year }).populate('leaveTypeId', 'name code').lean() : [],
            empId ? LeaveRequest.find({ employeeId: empId }).sort({ createdAt: -1 }).limit(20).lean() : [],
            empId ? AttendanceRecord.find({ employeeId: empId }).sort({ date: -1 }).limit(30).lean() : [],
            empId ? FileAsset.find({ employeeId: empId, visibility: { $ne: 'confidential' }, isArchived: { $ne: true } }).lean() : [],
            empId ? TrainingProgram.find({ 'enrollments.employeeId': empId }).sort({ startDate: -1 }).lean() : [],
            empId ? PerformanceReview.find({ employeeId: empId }).select('-hrEvaluation').populate('cycleId', 'name periodStart periodEnd').lean() : [],
            Announcement.find({
                isActive: true,
                $or: [{ targetDepartment: 'All' }, { targetDepartment: req.user.department || 'All' }]
            }).sort({ createdAt: -1 }).limit(15).lean(),
            empId ? HrRequest.find({ employeeId: empId }).sort({ createdAt: -1 }).limit(20).lean() : [],
            Notification.countDocuments({ recipientUserId: req.user.id, isRead: false })
        ]);

        res.json({
            linked: Boolean(employee),
            employee,
            tasks,
            leaveBalances: leaveBalances.map((b) => ({
                ...b,
                remaining: Math.max(0, (b.entitled || 0) + (b.carriedForward || 0) - (b.used || 0) - (b.pending || 0))
            })),
            leaveRequests,
            attendance,
            documents,
            trainings,
            reviews,
            announcements,
            hrRequests,
            unreadNotifications
        });
    } catch (err) {
        next(err);
    }
});

// Submit HR / Profile Update Request via Self-Service
router.post('/hr-requests', async (req, res, next) => {
    try {
        let empId = req.user.employeeId;
        if (!empId && req.user.email) {
            const e = await Employee.findOne({ email: req.user.email.toLowerCase() }).select('_id').lean();
            empId = e?._id || null;
        }
        if (!empId) {
            return res.status(400).json({ message: 'Your user account is not yet linked to an Employee Master profile. Please contact HR.' });
        }

        const { requestType, subject, details = '', requestedChanges = null } = req.body || {};
        if (!requestType || !subject) return res.status(400).json({ message: 'requestType and subject are required' });

        const doc = await HrRequest.create({
            organizationId: req.user.organizationId || null,
            employeeId: empId,
            requestType,
            subject: String(subject).trim(),
            details: String(details).trim(),
            requestedChanges,
            status: 'Submitted'
        });
        res.status(201).json(doc);
    } catch (err) {
        next(err);
    }
});

// HR endpoints for managing Announcements & Employee HR Requests
router.get('/announcements', async (req, res, next) => {
    try {
        const list = await Announcement.find({ isActive: true }).sort({ createdAt: -1 }).limit(30).lean();
        res.json({ announcements: list });
    } catch (err) {
        next(err);
    }
});

router.post('/announcements', requireHrAccess, async (req, res, next) => {
    try {
        const { title, body, category = 'General', targetDepartment = 'All' } = req.body || {};
        if (!title || !body) return res.status(400).json({ message: 'Title and body are required' });
        const doc = await Announcement.create({
            organizationId: req.user.organizationId || null,
            title: String(title).trim(),
            body: String(body).trim(),
            category,
            targetDepartment,
            publishedBy: req.user.fullName || req.user.username
        });
        res.status(201).json(doc);
    } catch (err) {
        next(err);
    }
});

router.get('/hr-requests/all', requireHrAccess, async (req, res, next) => {
    try {
        const list = await HrRequest.find()
            .populate('employeeId', 'fullName employeeCode department departmentName')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ requests: list });
    } catch (err) {
        next(err);
    }
});

router.patch('/hr-requests/:id', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid request id' });
        const { status, hrResponse } = req.body || {};
        const doc = await HrRequest.findByIdAndUpdate(
            req.params.id,
            { $set: { ...(status ? { status } : {}), ...(hrResponse !== undefined ? { hrResponse } : {}), handledBy: req.user.fullName || req.user.username } },
            { returnDocument: 'after' }
        );
        if (!doc) return res.status(404).json({ message: 'HR request not found' });
        res.json(doc);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
