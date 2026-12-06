const express = require('express');
const mongoose = require('mongoose');
const Task = require('../models/Task');
const { authMiddleware, requireNonReadOnly, departmentEditMiddleware } = require('../middleware/auth');
const { escapeRegex } = require('../middleware/security');
const { recordAudit } = require('../services/auditService');
const { getOrgScopeFilter, resolveUserOrgId } = require('../utils/orgScope');

const router = express.Router();

router.use(authMiddleware);

async function reconcileParentProgress(parentTaskId) {
    if (!parentTaskId) return;
    const siblings = await Task.find({ parentTaskId, isArchived: { $ne: true } }).lean();
    if (siblings.length === 0) return;

    const completedCount = siblings.filter((s) => s.status === 'Completed').length;
    const avgProgress = Math.round(
        siblings.reduce((acc, s) => acc + (s.status === 'Completed' ? 100 : (s.progressPercent || 0)), 0) / siblings.length
    );

    const update = { progressPercent: avgProgress };
    if (completedCount === siblings.length) {
        update.status = 'Completed';
        update.completedAt = new Date();
    }
    await Task.updateOne({ _id: parentTaskId }, { $set: update });
}

router.get('/', async (req, res, next) => {
    try {
        const { module, projectId, planId, department, status, priority, search, parentTaskId, page = 1, limit = 100 } = req.query;
        const orgFilter = await getOrgScopeFilter(req);
        const filter = { ...orgFilter, isArchived: { $ne: true } };

        if (module && module !== 'all') filter.module = module;
        if (projectId && mongoose.Types.ObjectId.isValid(projectId)) filter.projectId = projectId;
        if (planId && mongoose.Types.ObjectId.isValid(planId)) filter.planId = planId;
        if (department && department !== 'all') filter.department = department;
        if (status && status !== 'all') filter.status = status;
        if (priority && priority !== 'all') filter.priority = priority;
        if (parentTaskId === 'null') filter.parentTaskId = null;
        else if (parentTaskId && mongoose.Types.ObjectId.isValid(parentTaskId)) filter.parentTaskId = parentTaskId;

        if (req.user.role === 'Employee' && req.user.employeeId) {
            filter.$or = [
                { assignedEmployeeIds: req.user.employeeId },
                { assignedUserIds: req.user.id },
                { createdBy: req.user.id }
            ];
        } else if (search && String(search).trim()) {
            const rx = new RegExp(escapeRegex(String(search).trim()), 'i');
            filter.$or = [{ title: rx }, { description: rx }, { department: rx }];
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 100));
        const skip = (pageNum - 1) * limitNum;

        const [totalRecords, tasks] = await Promise.all([
            Task.countDocuments(filter),
            Task.find(filter).sort({ dueDate: 1, createdAt: -1 }).skip(skip).limit(limitNum).lean()
        ]);

        res.json({
            data: tasks,
            currentPage: pageNum,
            totalPages: Math.ceil(totalRecords / limitNum),
            totalRecords
        });
    } catch (err) {
        next(err);
    }
});

router.post('/', requireNonReadOnly, departmentEditMiddleware, async (req, res, next) => {
    try {
        const body = req.body || {};
        const title = String(body.title || '').trim();
        if (!title) return res.status(400).json({ message: 'Task title is required' });

        const orgId = await resolveUserOrgId(req);
        const task = await Task.create({
            organizationId: orgId,
            module: body.module || 'task_management',
            projectId: body.projectId && mongoose.isValidObjectId(body.projectId) ? body.projectId : null,
            planId: body.planId && mongoose.isValidObjectId(body.planId) ? body.planId : null,
            department: String(body.department || req.user.department || '').trim(),
            parentTaskId: body.parentTaskId && mongoose.isValidObjectId(body.parentTaskId) ? body.parentTaskId : null,
            title,
            description: String(body.description || '').trim(),
            priority: body.priority || 'Medium',
            status: body.status || 'Todo',
            startDate: String(body.startDate || ''),
            dueDate: String(body.dueDate || ''),
            completedAt: body.status === 'Completed' ? new Date() : null,
            assignedEmployeeIds: Array.isArray(body.assignedEmployeeIds) ? body.assignedEmployeeIds : [],
            assignedUserIds: Array.isArray(body.assignedUserIds) ? body.assignedUserIds : [],
            assigneeNames: Array.isArray(body.assigneeNames) ? body.assigneeNames : [],
            progressPercent: body.status === 'Completed' ? 100 : (Number(body.progressPercent) || 0),
            remarks: String(body.remarks || ''),
            approvalRequired: Boolean(body.approvalRequired),
            isRecurring: Boolean(body.isRecurring),
            recurrenceRule: body.recurrenceRule || {},
            estimatedHours: Number(body.estimatedHours) || 0,
            createdBy: req.user.id,
            activityHistory: [
                {
                    userId: req.user.id,
                    username: req.user.username,
                    action: 'CREATED',
                    note: `Task "${title}" created`
                }
            ]
        });

        await reconcileParentProgress(task.parentTaskId);

        await recordAudit({
            req,
            action: 'TASK_CREATED',
            module: task.module,
            resourceType: 'Task',
            resourceId: task._id,
            summary: `Created task "${task.title}"`
        });

        res.status(201).json(task);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id', requireNonReadOnly, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid task id' });
        }
        const task = await Task.findById(req.params.id);
        if (!task) return res.status(404).json({ message: 'Task not found' });

        if (req.user.organizationId && task.organizationId && String(task.organizationId) !== String(req.user.organizationId)) {
            return res.status(403).json({ message: 'Cross-organization access denied' });
        }

        if (req.user.department && task.department && req.user.department !== task.department && !['Admin', 'SystemAdmin', 'OrgAdmin'].includes(req.user.role)) {
            return res.status(403).json({ message: 'Access denied for this department task' });
        }

        const body = req.body || {};
        const prevStatus = task.status;
        const fields = [
            'title', 'description', 'priority', 'status', 'startDate', 'dueDate',
            'assignedEmployeeIds', 'assignedUserIds', 'assigneeNames',
            'progressPercent', 'remarks', 'approvalStatus', 'estimatedHours', 'loggedHours', 'isArchived'
        ];
        for (const f of fields) {
            if (body[f] !== undefined) task[f] = body[f];
        }

        if (body.status === 'Completed' && prevStatus !== 'Completed') {
            task.completedAt = new Date();
            task.progressPercent = 100;
        } else if (body.status && body.status !== 'Completed' && prevStatus === 'Completed') {
            task.completedAt = null;
        }

        task.activityHistory.push({
            userId: req.user.id,
            username: req.user.username,
            action: 'UPDATED',
            note: body.comment || (prevStatus !== task.status ? `Status changed: ${prevStatus} → ${task.status}` : 'Task updated')
        });

        await task.save();
        await reconcileParentProgress(task.parentTaskId);

        res.json(task);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/comments', async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid task id' });
        }
        const note = String(req.body?.comment || '').trim();
        if (!note) return res.status(400).json({ message: 'Comment is required' });

        const task = await Task.findByIdAndUpdate(
            req.params.id,
            {
                $push: {
                    activityHistory: {
                        userId: req.user.id,
                        username: req.user.username,
                        action: 'COMMENT',
                        note
                    }
                }
            },
            { returnDocument: 'after' }
        );
        if (!task) return res.status(404).json({ message: 'Task not found' });
        res.json(task);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id', requireNonReadOnly, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid task id' });
        }
        const task = await Task.findByIdAndUpdate(
            req.params.id,
            { $set: { isArchived: true } },
            { returnDocument: 'after' }
        );
        if (!task) return res.status(404).json({ message: 'Task not found' });
        res.json({ ok: true, id: task._id });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
module.exports.reconcileParentProgress = reconcileParentProgress;
