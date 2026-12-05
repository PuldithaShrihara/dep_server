const express = require('express');
const mongoose = require('mongoose');
const HrMember = require('../models/HrMember');
const HrArea = require('../models/HrArea');
const HrTask = require('../models/HrTask');
const HrCompletion = require('../models/HrCompletion');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { ensureRecruitmentTasksFromSeed } = require('../utils/seedHrEntities');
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

function formatCompletionDoc(c) {
    const task = c.task;
    const member = c.member;
    const area = task && typeof task === 'object' && task.area && typeof task.area === 'object' ? task.area : null;
    const observedBy = c.observedBy;
    return {
        completionId: String(c._id),
        taskId: task ? String(task._id || task) : null,
        taskLabel: task && task.label ? task.label : '',
        areaTitle: area && area.title ? area.title : '',
        memberId: member ? String(member._id || member) : null,
        memberName: member && member.name ? member.name : '',
        memberRole: member && member.role ? member.role : '',
        observedById: observedBy ? String(observedBy._id || observedBy) : null,
        observedByName: observedBy && observedBy.name ? observedBy.name : '',
        observedByRole: observedBy && observedBy.role ? observedBy.role : '',
        remarks: c.remarks || '',
        evidenceNote: c.evidenceNote || '',
        evidenceFileId: c.evidenceFileId ? String(c.evidenceFileId) : null,
        approvalStatus: c.approvalStatus || 'Approved',
        approvedAt: c.approvedAt || null,
        completedAt: c.completedAt
    };
}

/** GET /api/hr/members */
router.get('/members', async (req, res, next) => {
    try {
        const list = await HrMember.find({ isArchived: { $ne: true } }).sort({ sortOrder: 1, name: 1 }).lean();
        res.json(list.map((m) => ({
            id: String(m._id),
            name: m.name,
            role: m.role,
            sortOrder: m.sortOrder,
            employeeId: m.employeeId ? String(m.employeeId) : null
        })));
    } catch (err) {
        next(err);
    }
});

/** POST /api/hr/members — add configurable HR officer */
router.post('/members', async (req, res, next) => {
    try {
        const { name, role, employeeId } = req.body || {};
        if (!name || !String(name).trim() || !role || !String(role).trim()) {
            return res.status(400).json({ message: 'Member name and role are required' });
        }
        const count = await HrMember.countDocuments();
        const doc = await HrMember.create({
            organizationId: req.user.organizationId || null,
            name: String(name).trim(),
            role: String(role).trim(),
            employeeId: employeeId && mongoose.isValidObjectId(employeeId) ? employeeId : null,
            sortOrder: count
        });
        res.status(201).json({ id: String(doc._id), name: doc.name, role: doc.role, sortOrder: doc.sortOrder });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'HR member with this name already exists' });
        next(err);
    }
});

/** GET /api/hr/areas — active areas with nested active tasks */
router.get('/areas', async (req, res, next) => {
    try {
        await ensureRecruitmentTasksFromSeed();
        const includeArchived = req.query.includeArchived === 'true';
        const areaFilter = includeArchived ? {} : { isArchived: { $ne: true } };
        const taskFilter = includeArchived ? {} : { isArchived: { $ne: true } };

        const [areas, tasks] = await Promise.all([
            HrArea.find(areaFilter).sort({ sortOrder: 1, title: 1 }).lean(),
            HrTask.find(taskFilter).lean()
        ]);

        const areaOrder = new Map(areas.map((a) => [String(a._id), a.sortOrder]));
        tasks.sort((a, b) => {
            const oa = areaOrder.get(String(a.area)) ?? 999;
            const ob = areaOrder.get(String(b.area)) ?? 999;
            if (oa !== ob) return oa - ob;
            return (a.sortOrder || 0) - (b.sortOrder || 0);
        });

        const byArea = new Map();
        for (const t of tasks) {
            const aid = String(t.area);
            if (!byArea.has(aid)) byArea.set(aid, []);
            byArea.get(aid).push({
                id: String(t._id),
                label: t.label,
                subLabel: t.subLabel || '',
                frequency: t.frequency || 'Monthly',
                dueDayOfMonth: t.dueDayOfMonth || null,
                requiresApproval: Boolean(t.requiresApproval),
                isCustom: Boolean(t.isCustom),
                isArchived: Boolean(t.isArchived)
            });
        }

        res.json(areas.map((a) => ({
            id: String(a._id),
            title: a.title,
            description: a.description || '',
            category: a.category,
            frequency: a.frequency,
            isSystemDefault: Boolean(a.isSystemDefault),
            isArchived: Boolean(a.isArchived),
            tasks: byArea.get(String(a._id)) || []
        })));
    } catch (err) {
        next(err);
    }
});

/** POST /api/hr/areas — create custom configurable HR function area (Phase 4.4) */
router.post('/areas', async (req, res, next) => {
    try {
        const { title, description = '', category = 'People & HR', frequency = 'Monthly' } = req.body || {};
        if (!title || !String(title).trim()) {
            return res.status(400).json({ message: 'Area title is required' });
        }
        const count = await HrArea.countDocuments();
        const area = await HrArea.create({
            organizationId: req.user.organizationId || null,
            title: String(title).trim(),
            description: String(description).trim(),
            category,
            frequency,
            sortOrder: count,
            isSystemDefault: false,
            isArchived: false
        });
        await recordAudit({
            req,
            action: 'HR_AREA_CREATED',
            module: 'hr',
            resourceType: 'HrArea',
            resourceId: area._id,
            summary: `Created HR function area "${area.title}"`
        });
        res.status(201).json({
            id: String(area._id),
            title: area.title,
            description: area.description,
            category: area.category,
            frequency: area.frequency,
            tasks: []
        });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'An HR area with this title already exists' });
        next(err);
    }
});

/** PATCH /api/hr/areas/:id — edit or archive an HR area */
router.patch('/areas/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid area id' });
        const { title, description, category, frequency, isArchived } = req.body || {};
        const update = {};
        if (title !== undefined && String(title).trim()) update.title = String(title).trim();
        if (description !== undefined) update.description = String(description).trim();
        if (category !== undefined) update.category = category;
        if (frequency !== undefined) update.frequency = frequency;
        if (isArchived !== undefined) update.isArchived = Boolean(isArchived);

        const area = await HrArea.findByIdAndUpdate(req.params.id, { $set: update }, { new: true, runValidators: true });
        if (!area) return res.status(404).json({ message: 'Area not found' });
        res.json({
            id: String(area._id),
            title: area.title,
            description: area.description,
            category: area.category,
            frequency: area.frequency,
            isArchived: area.isArchived
        });
    } catch (err) {
        next(err);
    }
});

/** GET /api/hr/tasks — flat list */
router.get('/tasks', async (req, res, next) => {
    try {
        const areas = await HrArea.find({ isArchived: { $ne: true } }).sort({ sortOrder: 1 }).select('_id sortOrder').lean();
        const areaOrder = new Map(areas.map((a) => [String(a._id), a.sortOrder]));
        const tasks = await HrTask.find({ isArchived: { $ne: true } })
            .populate('area', 'title category frequency sortOrder')
            .lean();
        tasks.sort((a, b) => {
            const oa = areaOrder.get(String(a.area?._id || a.area)) ?? 999;
            const ob = areaOrder.get(String(b.area?._id || b.area)) ?? 999;
            if (oa !== ob) return oa - ob;
            return (a.sortOrder || 0) - (b.sortOrder || 0);
        });
        res.json(
            tasks.map((t) => ({
                id: String(t._id),
                label: t.label,
                subLabel: t.subLabel || '',
                frequency: t.frequency || 'Monthly',
                dueDayOfMonth: t.dueDayOfMonth || null,
                requiresApproval: Boolean(t.requiresApproval),
                isCustom: Boolean(t.isCustom),
                areaId: t.area ? String(t.area._id) : null,
                areaTitle: t.area?.title || '',
                category: t.area?.category || ''
            }))
        );
    } catch (err) {
        next(err);
    }
});

/** POST /api/hr/tasks — add a new custom task to an area */
router.post('/tasks', async (req, res, next) => {
    try {
        const { areaId, label, subLabel, frequency, dueDayOfMonth, requiresApproval } = req.body || {};
        if (!mongoose.isValidObjectId(areaId)) return res.status(400).json({ message: 'Invalid areaId' });
        if (!label || !String(label).trim()) return res.status(400).json({ message: 'Task label is required' });

        const area = await HrArea.findById(areaId);
        if (!area) return res.status(404).json({ message: 'Area not found' });

        const currentCount = await HrTask.countDocuments({ area: areaId });
        const newTask = await HrTask.create({
            organizationId: req.user.organizationId || null,
            area: areaId,
            label: String(label).trim(),
            subLabel: subLabel ? String(subLabel).trim() : '',
            frequency: frequency || area.frequency || 'Monthly',
            dueDayOfMonth: dueDayOfMonth ? Number(dueDayOfMonth) : null,
            requiresApproval: Boolean(requiresApproval),
            isCustom: true,
            isArchived: false,
            sortOrder: currentCount
        });

        await recordAudit({
            req,
            action: 'HR_TASK_CREATED',
            module: 'hr',
            resourceType: 'HrTask',
            resourceId: newTask._id,
            summary: `Created custom HR task "${newTask.label}" in "${area.title}"`
        });

        res.status(201).json({
            id: String(newTask._id),
            label: newTask.label,
            subLabel: newTask.subLabel,
            frequency: newTask.frequency,
            dueDayOfMonth: newTask.dueDayOfMonth,
            requiresApproval: newTask.requiresApproval,
            isCustom: true,
            areaId: String(newTask.area),
            areaTitle: area.title,
            category: area.category
        });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'A task with this label already exists in this area' });
        next(err);
    }
});

/** PATCH /api/hr/tasks/:id — edit or archive task without destroying completion history */
router.patch('/tasks/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid task id' });
        const { label, subLabel, frequency, dueDayOfMonth, requiresApproval, isArchived } = req.body || {};
        const update = {};
        if (label !== undefined && String(label).trim()) update.label = String(label).trim();
        if (subLabel !== undefined) update.subLabel = String(subLabel).trim();
        if (frequency !== undefined) update.frequency = frequency;
        if (dueDayOfMonth !== undefined) update.dueDayOfMonth = dueDayOfMonth ? Number(dueDayOfMonth) : null;
        if (requiresApproval !== undefined) update.requiresApproval = Boolean(requiresApproval);
        if (isArchived !== undefined) update.isArchived = Boolean(isArchived);

        const task = await HrTask.findByIdAndUpdate(req.params.id, { $set: update }, { new: true });
        if (!task) return res.status(404).json({ message: 'Task not found' });
        res.json({ id: String(task._id), ...task.toObject() });
    } catch (err) {
        next(err);
    }
});

/** DELETE /api/hr/tasks/:id — archives task instead of wiping historical HrCompletion records! */
router.delete('/tasks/:id', async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid task id' });

        const task = await HrTask.findByIdAndUpdate(id, { $set: { isArchived: true } }, { new: true });
        if (!task) return res.status(404).json({ message: 'Task not found' });

        await recordAudit({
            req,
            action: 'HR_TASK_ARCHIVED',
            module: 'hr',
            resourceType: 'HrTask',
            resourceId: id,
            summary: `Archived HR task "${task.label}" (historical completions preserved)`
        });

        res.json({ message: 'Task archived and historical completions preserved' });
    } catch (err) {
        next(err);
    }
});

/** GET /api/hr/completions/by-member?month=&year= */
router.get('/completions/by-member', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const list = await HrCompletion.find({ month: parsed.month, year: parsed.year })
            .populate('member', 'name role sortOrder')
            .lean();

        const byMember = new Map();
        for (const c of list) {
            if (!c.member) continue;
            const mid = String(c.member._id);
            if (!byMember.has(mid)) {
                byMember.set(mid, {
                    memberId: mid,
                    memberName: c.member.name,
                    memberRole: c.member.role,
                    count: 0
                });
            }
            byMember.get(mid).count += 1;
        }
        res.json(Array.from(byMember.values()).sort((a, b) => b.count - a.count));
    } catch (err) {
        next(err);
    }
});

/** GET /api/hr/completions/by-area?month=&year= */
router.get('/completions/by-area', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const [areas, tasks, completions] = await Promise.all([
            HrArea.find({ isArchived: { $ne: true } }).lean(),
            HrTask.find({ isArchived: { $ne: true } }).select('_id area').lean(),
            HrCompletion.find({ month: parsed.month, year: parsed.year })
                .populate({ path: 'task', select: 'area', populate: { path: 'area', select: 'title' } })
                .lean()
        ]);

        const totalByArea = new Map();
        for (const t of tasks) {
            const aid = String(t.area);
            totalByArea.set(aid, (totalByArea.get(aid) || 0) + 1);
        }

        const byArea = new Map();
        for (const a of areas) {
            const aid = String(a._id);
            byArea.set(aid, {
                areaId: aid,
                areaTitle: a.title,
                category: a.category,
                count: 0,
                totalTasks: totalByArea.get(aid) || 0
            });
        }

        for (const c of completions) {
            const area = c.task?.area;
            const aid = area ? String(area._id) : 'unknown';
            if (!byArea.has(aid)) {
                byArea.set(aid, { areaId: aid, areaTitle: area?.title || 'Archived Area', category: 'Other', count: 0, totalTasks: 0 });
            }
            byArea.get(aid).count += 1;
        }

        res.json(Array.from(byArea.values()).map((row) => ({
            ...row,
            percentage: row.totalTasks > 0 ? Math.min(100, Math.round((row.count / row.totalTasks) * 100)) : 0
        })));
    } catch (err) {
        next(err);
    }
});

/** GET /api/hr/completions/summary?month=&year= */
router.get('/completions/summary', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const [totalTasks, completedCount, memberIds] = await Promise.all([
            HrTask.countDocuments({ isArchived: { $ne: true } }),
            HrCompletion.countDocuments({ month: parsed.month, year: parsed.year }),
            HrCompletion.distinct('member', { month: parsed.month, year: parsed.year })
        ]);

        const completionPercent = totalTasks === 0 ? 0 : Math.min(100, Math.round((completedCount / totalTasks) * 100));
        res.json({ totalTasks, completedCount, completionPercent, activeMembersCount: memberIds.length });
    } catch (err) {
        next(err);
    }
});

/** POST /api/hr/completions */
router.post('/completions', async (req, res, next) => {
    try {
        const { taskId, memberId, observedByMemberId, remarks, evidenceNote, evidenceFileId, month, year } = req.body || {};
        if (!mongoose.isValidObjectId(taskId) || !mongoose.isValidObjectId(memberId)) {
            return res.status(400).json({ message: 'taskId and memberId must be valid ids' });
        }
        const m = parseInt(month, 10);
        const y = parseInt(year, 10);
        if (!Number.isFinite(m) || m < 1 || m > 12) return res.status(400).json({ message: 'month must be 1-12' });
        if (!Number.isFinite(y) || y < 2000 || y > 2100) return res.status(400).json({ message: 'invalid year' });

        const [task, member] = await Promise.all([HrTask.findById(taskId), HrMember.findById(memberId)]);
        if (!task) return res.status(404).json({ message: 'Task not found' });
        if (!member) return res.status(404).json({ message: 'Member not found' });

        let observedMember = null;
        if (observedByMemberId) {
            if (!mongoose.isValidObjectId(observedByMemberId)) {
                return res.status(400).json({ message: 'observedByMemberId must be a valid id' });
            }
            observedMember = await HrMember.findById(observedByMemberId);
            if (!observedMember) return res.status(404).json({ message: 'Observed member not found' });
        }

        let doc;
        try {
            doc = await HrCompletion.create({
                organizationId: req.user.organizationId || null,
                task: task._id,
                member: member._id,
                observedBy: observedMember ? observedMember._id : member._id,
                remarks: typeof remarks === 'string' ? remarks : '',
                evidenceNote: typeof evidenceNote === 'string' ? evidenceNote : '',
                evidenceFileId: evidenceFileId && mongoose.isValidObjectId(evidenceFileId) ? evidenceFileId : null,
                approvalStatus: task.requiresApproval ? 'Pending' : 'Approved',
                completedAt: new Date(),
                month: m,
                year: y
            });
        } catch (e) {
            if (e && e.code === 11000) {
                return res.status(409).json({ message: 'This task is already completed for the selected month/year' });
            }
            throw e;
        }

        const populated = await HrCompletion.findById(doc._id)
            .populate({ path: 'task', populate: { path: 'area', select: 'title' } })
            .populate('member', 'name role')
            .populate('observedBy', 'name role')
            .lean();

        res.status(201).json({ ...formatCompletionDoc(populated), message: 'Completion saved' });
    } catch (err) {
        next(err);
    }
});

/** DELETE /api/hr/completions/:id */
router.delete('/completions/:id', async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid completion id' });
        const result = await HrCompletion.deleteOne({ _id: id });
        if (result.deletedCount === 0) return res.status(404).json({ message: 'Completion not found' });
        res.json({ message: 'Completion removed' });
    } catch (err) {
        next(err);
    }
});

/** PATCH /api/hr/completions/:id */
router.patch('/completions/:id', async (req, res, next) => {
    try {
        const { id } = req.params;
        const { memberId, observedByMemberId, remarks, evidenceNote, evidenceFileId, approvalStatus } = req.body || {};
        if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid completion ID' });

        const updateData = {};
        if (memberId) {
            if (!mongoose.isValidObjectId(memberId)) return res.status(400).json({ message: 'Invalid Assigned Member ID' });
            updateData.member = memberId;
        }
        if (observedByMemberId !== undefined) {
            if (!observedByMemberId || observedByMemberId === '') {
                updateData.observedBy = null;
            } else if (mongoose.isValidObjectId(observedByMemberId)) {
                updateData.observedBy = observedByMemberId;
            } else {
                return res.status(400).json({ message: 'Invalid Observed Member ID' });
            }
        }
        if (typeof remarks === 'string') updateData.remarks = remarks;
        if (typeof evidenceNote === 'string') updateData.evidenceNote = evidenceNote;
        if (evidenceFileId !== undefined) {
            updateData.evidenceFileId = evidenceFileId && mongoose.isValidObjectId(evidenceFileId) ? evidenceFileId : null;
        }
        if (approvalStatus && ['Pending', 'Approved', 'Revision Required'].includes(approvalStatus)) {
            updateData.approvalStatus = approvalStatus;
            if (approvalStatus === 'Approved') {
                updateData.approvedBy = req.user.id;
                updateData.approvedAt = new Date();
            }
        }

        const updated = await HrCompletion.findByIdAndUpdate(id, { $set: updateData }, { new: true })
            .populate({ path: 'task', populate: { path: 'area', select: 'title category frequency' } })
            .populate('member', 'name role')
            .populate('observedBy', 'name role')
            .lean();

        if (!updated) return res.status(404).json({ message: 'Matching completion record not found' });
        res.json(formatCompletionDoc(updated));
    } catch (err) {
        next(err);
    }
});

/** GET /api/hr/completions?month=&year= */
router.get('/completions', async (req, res, next) => {
    try {
        const parsed = parseMonthYear(req);
        if (parsed.error) return res.status(400).json({ message: parsed.error });

        const list = await HrCompletion.find({ month: parsed.month, year: parsed.year })
            .populate({ path: 'task', populate: { path: 'area', select: 'title category frequency' } })
            .populate('member', 'name role')
            .populate('observedBy', 'name role')
            .sort({ completedAt: -1 })
            .lean();

        res.json(list.map(formatCompletionDoc));
    } catch (err) {
        next(err);
    }
});

module.exports = router;
