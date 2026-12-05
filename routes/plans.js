const express = require('express');
const mongoose = require('mongoose');
const Plan = require('../models/Plan');
const Product = require('../models/Product');
const Department = require('../models/Department');
const { authMiddleware, departmentEditMiddleware, requireWriteAccess } = require('../middleware/auth');
const { validateObjectIdParams } = require('../middleware/security');
const HrTask = require('../models/HrTask');
const HrCompletion = require('../models/HrCompletion');
const {
    reconcileRdMainTask,
    reconcileRdMainTasks,
    attachSubtaskTaskIds,
    migrateLegacyRdTasksToNested
} = require('../utils/rdTasks');
const { monthToNumber } = require('../utils/planProgress');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

function findSubtaskInPlan(plan, subtaskId) {
    if (!plan.rdMainTasks?.length) return null;
    const sid = subtaskId.toString();
    for (let mi = 0; mi < plan.rdMainTasks.length; mi++) {
        const mt = plan.rdMainTasks[mi];
        const si = mt.subtasks.findIndex((s) => s._id.toString() === sid);
        if (si !== -1) return { mainTask: mt, mainIndex: mi, subIndex: si, sub: mt.subtasks[si] };
    }
    return null;
}

function isMarketingTaskCompleted(task) {
    const status = (task?.status || '').toLowerCase();
    return status === 'completed' || (task?.done === true && !status);
}

function isMarketingSubtask(task) {
    return !!task?._isSubtask || (task?.product === '' && (task?.mediaType !== '' || task?.mainGoal !== ''));
}

function formatDateTime(value) {
    const date = value instanceof Date ? value : new Date(value);
    const pad = (num) => String(num).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function completeMarketingTask(task, completedAt) {
    return {
        ...task,
        done: true,
        status: 'completed',
        dateCompleted: task.dateCompleted || task.completedTime || completedAt,
        completedTime: task.completedTime || formatDateTime(completedAt)
    };
}

function cascadeCompletedMarketingMainTasks(tasks = []) {
    if (!Array.isArray(tasks)) return tasks;
    const cascaded = tasks.map((task) => ({ ...task }));
    for (let index = 0; index < cascaded.length; index++) {
        const task = cascaded[index];
        if (isMarketingSubtask(task) || !isMarketingTaskCompleted(task)) continue;
        const completedAt = task.dateCompleted || task.completedTime || new Date();
        for (let childIndex = index + 1; childIndex < cascaded.length; childIndex++) {
            if (!isMarketingSubtask(cascaded[childIndex])) break;
            cascaded[childIndex] = completeMarketingTask(cascaded[childIndex], completedAt);
        }
    }
    return cascaded;
}

function applyNestedCompletionDate(task, incomingStatus, incomingIsDone) {
    const status = incomingStatus !== undefined ? incomingStatus : task.status;
    const isDone = incomingIsDone !== undefined ? incomingIsDone : task.isDone;
    const normalizedStatus = (status || '').toLowerCase();
    const completed = normalizedStatus === 'completed' || (isDone === true && !normalizedStatus);
    task.dateCompleted = completed ? (task.dateCompleted || new Date()) : null;
}

function normalizeMarketingTaskCompletionDates(incomingTasks = [], existingTasks = []) {
    if (!Array.isArray(incomingTasks)) return incomingTasks;
    return incomingTasks.map((task, index) => {
        const nextTask = { ...task };
        const previousTask = existingTasks[index] || {};
        if (isMarketingTaskCompleted(nextTask)) {
            const existingDate =
                nextTask.dateCompleted ||
                nextTask.completedTime ||
                previousTask.dateCompleted ||
                previousTask.completedTime;
            const date = existingDate ? new Date(existingDate) : new Date();
            nextTask.dateCompleted = Number.isNaN(date.getTime()) ? new Date() : date;
            if (!nextTask.completedTime) {
                nextTask.completedTime = formatDateTime(nextTask.dateCompleted);
            }
        } else {
            nextTask.dateCompleted = null;
            nextTask.completedTime = '';
        }
        return nextTask;
    });
}

// Get reusable plan templates
router.get('/templates', authMiddleware, async (req, res, next) => {
    try {
        const filter = { isTemplate: true, isArchived: { $ne: true } };
        if (req.query.department && mongoose.Types.ObjectId.isValid(req.query.department)) {
            filter.department = req.query.department;
        }
        const templates = await Plan.find(filter).populate('department', 'name').sort({ createdAt: -1 }).lean();
        res.json(templates);
    } catch (err) {
        next(err);
    }
});

// Get plans for a department - ALL authenticated users with access can view
router.get('/department/:deptId', authMiddleware, validateObjectIdParams('deptId'), async (req, res, next) => {
    try {
        const dept = await Department.findById(req.params.deptId).lean();
        if (!dept) return res.status(404).json({ message: 'Department not found' });

        // Enforce department visibility boundary if user is department-scoped
        if (req.user.department && req.user.department !== dept.name) {
            return res.status(403).json({ message: 'Access denied for this department' });
        }

        const { page, limit, planType, year, includeTemplates } = req.query;
        const filter = {
            department: req.params.deptId,
            isArchived: { $ne: true }
        };
        if (includeTemplates !== 'true') filter.isTemplate = { $ne: true };
        if (planType && ['Monthly', 'Quarterly', 'Annual'].includes(planType)) filter.planType = planType;
        if (year && Number.isFinite(Number(year))) filter.year = Number(year);

        const baseQuery = Plan.find(filter)
            .populate('products')
            .select('-tasks -rdMainTasks')
            .sort({ year: -1, month: -1, createdAt: -1 });

        const addHrStats = async (plansList) => {
            if (dept.name === 'Admin') {
                const totalTasks = await HrTask.countDocuments({ isArchived: { $ne: true } });
                const hrCompletions = await HrCompletion.aggregate([
                    { $group: { _id: { month: '$month', year: '$year' }, count: { $sum: 1 } } }
                ]);
                const completionMap = new Map();
                hrCompletions.forEach((c) => {
                    completionMap.set(`${c._id.month}-${c._id.year}`, c.count);
                });

                for (const plan of plansList) {
                    const mNum = monthToNumber(plan.month);
                    if (mNum) {
                        const completedCount = completionMap.get(`${mNum}-${plan.year}`) || 0;
                        plan.hrStats = {
                            total: totalTasks,
                            completed: completedCount,
                            percentage: totalTasks > 0 ? Math.min(100, Math.round((completedCount / totalTasks) * 100)) : 0
                        };
                    } else {
                        plan.hrStats = { total: totalTasks, completed: 0, percentage: 0 };
                    }
                }
            }
        };

        if (page !== undefined) {
            const pageNum = Math.max(1, parseInt(page, 10) || 1);
            const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
            const skipNum = (pageNum - 1) * limitNum;

            const totalRecords = await Plan.countDocuments(filter);
            const totalPages = Math.max(1, Math.ceil(totalRecords / limitNum));

            const plans = await baseQuery.skip(skipNum).limit(limitNum).lean();
            await addHrStats(plans);

            return res.json({
                data: plans,
                currentPage: pageNum,
                totalPages,
                totalRecords,
                hasNextPage: pageNum < totalPages,
                hasPreviousPage: pageNum > 1
            });
        }

        const plans = await baseQuery.lean();
        await addHrStats(plans);
        res.json(plans);
    } catch (err) {
        next(err);
    }
});

// Create a new plan (supports Monthly, Quarterly, Annual, and cloning from Template)
router.post('/', authMiddleware, departmentEditMiddleware, async (req, res, next) => {
    try {
        const {
            department,
            month,
            year,
            title,
            description,
            target,
            objectives,
            planType,
            quarter,
            kpis,
            isTemplate,
            templateName,
            isRecurring,
            templateId,
            tasks,
            rdMainTasks
        } = req.body || {};

        if (!department || !mongoose.Types.ObjectId.isValid(department)) {
            return res.status(400).json({ message: 'Valid department id is required' });
        }
        if (!title || !String(title).trim()) {
            return res.status(400).json({ message: 'Plan title is required' });
        }
        const parsedYear = Number(year);
        if (!Number.isFinite(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
            return res.status(400).json({ message: 'Valid year is required' });
        }

        let initialTasks = Array.isArray(tasks) ? tasks : [];
        let initialRdTasks = rdMainTasks;
        let initialObjectives = Array.isArray(objectives) ? objectives : [];
        let initialKpis = Array.isArray(kpis) ? kpis : [];

        if (templateId && mongoose.Types.ObjectId.isValid(templateId)) {
            const tpl = await Plan.findById(templateId).lean();
            if (tpl) {
                if (initialTasks.length === 0 && Array.isArray(tpl.tasks)) {
                    initialTasks = tpl.tasks.map((t) => ({
                        ...t,
                        _id: undefined,
                        done: false,
                        status: 'planning',
                        dateCompleted: null,
                        completedTime: ''
                    }));
                }
                if (!initialRdTasks && Array.isArray(tpl.rdMainTasks)) {
                    initialRdTasks = tpl.rdMainTasks.map((mt) => ({
                        ...mt,
                        _id: undefined,
                        status: 'planning',
                        isDone: false,
                        dateCompleted: null,
                        subtasks: (mt.subtasks || []).map((s) => ({
                            ...s,
                            _id: undefined,
                            status: 'planning',
                            isDone: false,
                            dateCompleted: null
                        }))
                    }));
                }
                if (initialObjectives.length === 0 && Array.isArray(tpl.objectives)) initialObjectives = tpl.objectives;
                if (initialKpis.length === 0 && Array.isArray(tpl.kpis)) initialKpis = tpl.kpis;
            }
        }

        const existingProducts = await Product.find({
            departmentId: department,
            isArchived: { $ne: true }
        }).select('_id').lean();
        const autoProductIds = existingProducts.map((p) => p._id);

        const newPlan = new Plan({
            organizationId: req.user.organizationId || null,
            department,
            planType: ['Monthly', 'Quarterly', 'Annual'].includes(planType) ? planType : 'Monthly',
            quarter: quarter ? Number(quarter) : null,
            month: String(month || (planType === 'Annual' ? 'Annual' : 'January')).trim(),
            year: parsedYear,
            title: String(title).trim(),
            description: String(description || ''),
            objectives: initialObjectives,
            target: String(target || ''),
            kpis: initialKpis,
            isTemplate: Boolean(isTemplate),
            templateName: templateName ? String(templateName).trim() : '',
            isRecurring: Boolean(isRecurring),
            createdBy: req.user.id,
            tasks: normalizeMarketingTaskCompletionDates(cascadeCompletedMarketingMainTasks(initialTasks)),
            rdMainTasks: initialRdTasks !== undefined ? initialRdTasks : undefined,
            products: autoProductIds
        });

        if (newPlan.rdMainTasks && newPlan.rdMainTasks.length) {
            newPlan.tasks = [];
        }

        const savedPlan = await newPlan.save();

        if (initialRdTasks === undefined && initialTasks.length > 0) {
            const dept = await Department.findById(department).lean();
            if (dept && dept.name === 'R&D') {
                savedPlan.rdMainTasks = migrateLegacyRdTasksToNested(initialTasks);
                savedPlan.tasks = [];
                await savedPlan.save();
            }
        }

        if (savedPlan.rdMainTasks?.length) {
            attachSubtaskTaskIds(savedPlan.rdMainTasks);
            reconcileRdMainTasks(savedPlan.rdMainTasks);
            await savedPlan.save();
        }

        await recordAudit({
            req,
            action: 'PLAN_CREATED',
            module: 'plans',
            resourceType: 'Plan',
            resourceId: savedPlan._id,
            summary: `Created ${savedPlan.planType} plan "${savedPlan.title}" (${savedPlan.month} ${savedPlan.year})`
        });

        const populatedPlan = await Plan.findById(savedPlan._id).populate('products').populate('department');
        res.status(201).json(populatedPlan);
    } catch (err) {
        next(err);
    }
});

// Get a single plan by ID
router.get('/:id', authMiddleware, validateObjectIdParams('id'), async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id)
            .populate('products')
            .populate('department')
            .populate('approvedBy', 'username fullName');

        if (!plan || plan.isArchived) {
            return res.status(404).json({ message: 'Plan not found' });
        }

        if (req.user.department && plan.department?.name && req.user.department !== plan.department.name) {
            return res.status(403).json({ message: 'Access denied for this department plan' });
        }

        res.json(plan);
    } catch (err) {
        next(err);
    }
});

// Update plan metadata, KPIs, objectives, approval/template flags
router.put('/:id', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const {
            title,
            month,
            year,
            status,
            products,
            description,
            target,
            objectives,
            kpis,
            planType,
            quarter,
            isTemplate,
            templateName,
            isRecurring
        } = req.body || {};

        const updateData = {};
        if (title !== undefined) updateData.title = String(title).trim();
        if (month !== undefined) updateData.month = String(month).trim();
        if (year !== undefined && Number.isFinite(Number(year))) updateData.year = Number(year);
        if (status !== undefined) updateData.status = status;
        if (products !== undefined && Array.isArray(products)) {
            updateData.products = products.filter((p) => mongoose.Types.ObjectId.isValid(p));
        }
        if (description !== undefined) updateData.description = String(description);
        if (target !== undefined) updateData.target = String(target);
        if (objectives !== undefined && Array.isArray(objectives)) updateData.objectives = objectives;
        if (kpis !== undefined && Array.isArray(kpis)) updateData.kpis = kpis;
        if (planType !== undefined) updateData.planType = planType;
        if (quarter !== undefined) updateData.quarter = quarter;
        if (isTemplate !== undefined) updateData.isTemplate = Boolean(isTemplate);
        if (templateName !== undefined) updateData.templateName = String(templateName).trim();
        if (isRecurring !== undefined) updateData.isRecurring = Boolean(isRecurring);

        const plan = await Plan.findByIdAndUpdate(req.params.id, { $set: updateData }, {
            new: true,
            runValidators: true
        });
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const populatedPlan = await Plan.findById(plan._id).populate('products').populate('department');
        res.json(populatedPlan);
    } catch (err) {
        next(err);
    }
});

// Plan Approval & Revision Workflow (Phase 4.1)
router.post('/:id/workflow', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const { action, feedback = '' } = req.body || {};
        if (!['submit', 'approve', 'request_revision'].includes(action)) {
            return res.status(400).json({ message: 'Action must be submit, approve, or request_revision' });
        }

        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const nextVersion = (plan.revisions?.length || 0) + 1;
        if (action === 'submit') {
            plan.approvalStatus = 'Submitted';
            plan.status = 'Submitted';
        } else if (action === 'approve') {
            plan.approvalStatus = 'Approved';
            plan.status = 'Approved';
            plan.approvedBy = req.user.id;
            plan.approvedAt = new Date();
            plan.managerFeedback = String(feedback || '');
        } else if (action === 'request_revision') {
            plan.approvalStatus = 'Revision Required';
            plan.status = 'Revision Required';
            plan.managerFeedback = String(feedback || '');
        }

        plan.revisions.push({
            version: nextVersion,
            status: plan.approvalStatus,
            feedback: String(feedback || ''),
            actorId: req.user.id,
            actorName: req.user.fullName || req.user.username
        });

        await plan.save();
        await recordAudit({
            req,
            action: `PLAN_${action.toUpperCase()}`,
            module: 'plans',
            resourceType: 'Plan',
            resourceId: plan._id,
            summary: `Plan "${plan.title}" transitioned to ${plan.approvalStatus}`
        });

        const populated = await Plan.findById(plan._id).populate('products').populate('department');
        res.json(populated);
    } catch (err) {
        next(err);
    }
});

// Update a plan's tasks and/or R&D nested rdMainTasks
router.put('/:id/tasks', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const { tasks, rdMainTasks, title, month, year, description, target, productMetrics, kpis } = req.body || {};

        if (title !== undefined) plan.title = String(title).trim();
        if (month !== undefined) plan.month = String(month).trim();
        if (year !== undefined && Number.isFinite(Number(year))) plan.year = Number(year);
        if (description !== undefined) plan.description = String(description);
        if (target !== undefined) plan.target = String(target);
        if (productMetrics !== undefined) plan.productMetrics = productMetrics;
        if (kpis !== undefined && Array.isArray(kpis)) plan.kpis = kpis;

        if (tasks !== undefined && Array.isArray(tasks)) {
            tasks.forEach((task) => {
                if (task.startDate && task.endDate) {
                    const [sYear, sMonth, sDay] = String(task.startDate).split('-');
                    const [eYear, eMonth, eDay] = String(task.endDate).split('-');
                    if (sYear && sMonth && sDay && eYear && eMonth && eDay) {
                        const start = Date.UTC(parseInt(sYear, 10), parseInt(sMonth, 10) - 1, parseInt(sDay, 10));
                        const end = Date.UTC(parseInt(eYear, 10), parseInt(eMonth, 10) - 1, parseInt(eDay, 10));
                        if (end < start) {
                            task.duration = '';
                        } else {
                            const diffDays = Math.floor(Math.abs(end - start) / (1000 * 60 * 60 * 24));
                            task.duration = diffDays === 1 ? '1 day' : `${diffDays} days`;
                        }
                    } else {
                        task.duration = '';
                    }
                } else {
                    task.duration = '';
                }
            });
            plan.tasks = normalizeMarketingTaskCompletionDates(cascadeCompletedMarketingMainTasks(tasks), plan.tasks || []);

            const dept = await Department.findById(plan.department).lean();
            if (dept && dept.name === 'R&D') {
                plan.rdMainTasks = migrateLegacyRdTasksToNested(tasks);
                plan.tasks = [];
            }
        }
        if (rdMainTasks !== undefined) {
            plan.rdMainTasks = rdMainTasks;
            plan.tasks = [];
        }

        await plan.save();

        if (plan.rdMainTasks?.length) {
            attachSubtaskTaskIds(plan.rdMainTasks);
            reconcileRdMainTasks(plan.rdMainTasks);
            await plan.save();
        }

        const populatedPlan = await Plan.findById(plan._id).populate('products').populate('department');
        res.json(populatedPlan);
    } catch (err) {
        next(err);
    }
});

// --- R&D granular CRUD (nested main tasks / subtasks) ---

router.post('/:id/rd/main-tasks', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const body = req.body || {};
        if (!plan.rdMainTasks) plan.rdMainTasks = [];
        plan.rdMainTasks.push({
            title: body.title || '',
            responsible: body.responsible || '',
            assignedEmployee: body.assignedEmployee || '',
            status: body.status || 'planning',
            remark: body.remark || '',
            startDate: body.startDate || '',
            endDate: body.endDate || '',
            isManualStatusOverride: !!body.isManualStatusOverride,
            dateCompleted: (body.status || '').toLowerCase() === 'completed' || (body.isDone === true && !body.status) ? new Date() : null,
            subtasks: []
        });
        attachSubtaskTaskIds(plan.rdMainTasks);
        await plan.save();
        res.status(201).json(plan);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/rd/main-tasks/:mainTaskId/subtasks', authMiddleware, validateObjectIdParams('id', 'mainTaskId'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const body = req.body || {};
        if (!plan.rdMainTasks) plan.rdMainTasks = [];

        const mt = plan.rdMainTasks.id(req.params.mainTaskId);
        if (!mt) return res.status(404).json({ message: 'Main task not found' });

        mt.subtasks.push({
            title: body.title || '',
            responsible: body.responsible || '',
            assignedEmployee: body.assignedEmployee || '',
            status: body.status || 'planning',
            remark: body.remark || '',
            startDate: body.startDate || '',
            endDate: body.endDate || '',
            dateCompleted: (body.status || '').toLowerCase() === 'completed' || (body.isDone === true && !body.status) ? new Date() : null,
            isDone: !!body.isDone,
            taskId: mt._id
        });
        reconcileRdMainTask(mt);
        attachSubtaskTaskIds(plan.rdMainTasks);
        await plan.save();
        res.status(201).json(plan);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/rd/main-tasks/:mainTaskId', authMiddleware, validateObjectIdParams('id', 'mainTaskId'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });
        if (!plan.rdMainTasks?.length) return res.status(404).json({ message: 'No R&D tasks on this plan' });

        const mt = plan.rdMainTasks.id(req.params.mainTaskId);
        if (!mt) return res.status(404).json({ message: 'Main task not found' });

        const body = req.body || {};
        if (body.title !== undefined) mt.title = body.title;
        if (body.responsible !== undefined) mt.responsible = body.responsible;
        if (body.assignedEmployee !== undefined) mt.assignedEmployee = body.assignedEmployee;
        if (body.remark !== undefined) mt.remark = body.remark;
        if (body.startDate !== undefined) mt.startDate = body.startDate;
        if (body.endDate !== undefined) mt.endDate = body.endDate;
        if (body.status !== undefined) {
            mt.status = body.status;
            if (body.isManualStatusOverride === undefined) mt.isManualStatusOverride = true;
        }
        if (body.isManualStatusOverride !== undefined) mt.isManualStatusOverride = !!body.isManualStatusOverride;
        if (body.status !== undefined || body.isDone !== undefined) {
            applyNestedCompletionDate(mt, body.status, body.isDone);
        }

        reconcileRdMainTask(mt);
        attachSubtaskTaskIds(plan.rdMainTasks);
        await plan.save();
        res.json(plan);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/rd/subtasks/:subtaskId', authMiddleware, validateObjectIdParams('id', 'subtaskId'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const loc = findSubtaskInPlan(plan, req.params.subtaskId);
        if (!loc) return res.status(404).json({ message: 'Subtask not found' });

        const s = loc.sub;
        const body = req.body || {};
        if (body.title !== undefined) s.title = body.title;
        if (body.responsible !== undefined) s.responsible = body.responsible;
        if (body.assignedEmployee !== undefined) s.assignedEmployee = body.assignedEmployee;
        if (body.status !== undefined) s.status = body.status;
        if (body.remark !== undefined) s.remark = body.remark;
        if (body.startDate !== undefined) s.startDate = body.startDate;
        if (body.endDate !== undefined) s.endDate = body.endDate;
        if (body.isDone !== undefined) s.isDone = !!body.isDone;
        if (body.status !== undefined || body.isDone !== undefined) {
            applyNestedCompletionDate(s, body.status, body.isDone);
        }

        s.taskId = loc.mainTask._id;
        reconcileRdMainTask(loc.mainTask);
        attachSubtaskTaskIds(plan.rdMainTasks);
        await plan.save();
        res.json(plan);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id/rd/main-tasks/:mainTaskId', authMiddleware, validateObjectIdParams('id', 'mainTaskId'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });
        if (!plan.rdMainTasks?.length) return res.status(404).json({ message: 'No R&D tasks on this plan' });

        const mt = plan.rdMainTasks.id(req.params.mainTaskId);
        if (!mt) return res.status(404).json({ message: 'Main task not found' });

        mt.deleteOne();
        await plan.save();
        res.json(plan);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id/rd/subtasks/:subtaskId', authMiddleware, validateObjectIdParams('id', 'subtaskId'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const loc = findSubtaskInPlan(plan, req.params.subtaskId);
        if (!loc) return res.status(404).json({ message: 'Subtask not found' });

        loc.mainTask.subtasks.splice(loc.subIndex, 1);
        reconcileRdMainTask(loc.mainTask);
        attachSubtaskTaskIds(plan.rdMainTasks);
        await plan.save();
        res.json(plan);
    } catch (err) {
        next(err);
    }
});

// --- Product Management (Bugs Fixed in Phase 1.9) ---

router.post('/:id/products', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const { productId, name, description = '', image = '', category = '' } = req.body || {};

        let resolvedProductId = null;
        if (productId) {
            if (!mongoose.Types.ObjectId.isValid(productId)) {
                return res.status(400).json({ message: 'Invalid productId' });
            }
            const product = await Product.findById(productId);
            if (!product) return res.status(404).json({ message: 'Linked global product not found' });
            resolvedProductId = product._id;
        } else {
            if (!name || !String(name).trim()) {
                return res.status(400).json({ message: 'productId or product name is required' });
            }
            const created = await Product.create({
                organizationId: req.user.organizationId || null,
                name: String(name).trim(),
                description: String(description || ''),
                image: String(image || ''),
                imageUrl: String(image || ''),
                category: String(category || ''),
                planId: plan._id,
                createdInPlanId: plan._id,
                departmentId: plan.department
            });
            resolvedProductId = created._id;
        }

        // Bug fix: never push null into plan.products; prevent duplicates
        await Plan.findByIdAndUpdate(plan._id, { $addToSet: { products: resolvedProductId } });
        const populatedPlan = await Plan.findById(plan._id).populate('products').populate('department');
        res.status(201).json(populatedPlan);
    } catch (err) {
        next(err);
    }
});

// Bug fix: populate products before filtering by name (previously filtered ObjectIds by .name!)
router.delete('/:id/products/:productName', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id).populate('products');
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        const pName = decodeURIComponent(req.params.productName || '').trim();
        const pNameLower = pName.toLowerCase();

        if (Array.isArray(plan.products)) {
            plan.products = plan.products
                .filter((p) => {
                    if (!p) return false;
                    const idStr = String(p._id || p);
                    const nameLower = String(p.name || '').trim().toLowerCase();
                    return idStr !== pName && nameLower !== pNameLower;
                })
                .map((p) => p._id || p);
        }

        if (Array.isArray(plan.tasks)) {
            const originalLength = plan.tasks.length;
            plan.tasks = plan.tasks.filter((t) => {
                const taskProdLower = (t.product || '').trim().toLowerCase();
                const taskAssetsLower = (t.assets || '').trim().toLowerCase();
                return taskProdLower !== pNameLower && taskAssetsLower !== pNameLower;
            });
            if (plan.tasks.length !== originalLength) {
                plan.markModified('tasks');
            }
        }

        await plan.save();
        const updated = await Plan.findById(plan._id).populate('products').populate('department');
        res.json(updated);
    } catch (err) {
        next(err);
    }
});

// Soft archive plan to preserve historical department plans
router.delete('/:id', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findByIdAndUpdate(
            req.params.id,
            { $set: { isArchived: true } },
            { new: true }
        );
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        await recordAudit({
            req,
            action: 'PLAN_ARCHIVED',
            module: 'plans',
            resourceType: 'Plan',
            resourceId: plan._id,
            summary: `Archived plan "${plan.title}" (${plan.month} ${plan.year})`
        });

        res.json({ message: 'Plan archived successfully' });
    } catch (err) {
        next(err);
    }
});

// Submit plan for manager/admin approval
router.post('/:id/submit', authMiddleware, validateObjectIdParams('id'), departmentEditMiddleware, async (req, res, next) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });
        plan.approvalStatus = 'Submitted';
        plan.status = 'Submitted';
        await plan.save();
        res.json(plan);
    } catch (err) {
        next(err);
    }
});

// Approve or request revision on a submitted plan
router.post('/:id/review', authMiddleware, validateObjectIdParams('id'), async (req, res, next) => {
    try {
        if (!['Admin', 'SystemAdmin', 'OrgAdmin', 'DepartmentHead', 'Manager', 'DeptHead'].includes(req.user.role)) {
            return res.status(403).json({ message: 'Only managers or administrators can review plans' });
        }
        const { decision, feedback } = req.body || {};
        if (!['approve', 'revision'].includes(decision)) {
            return res.status(400).json({ message: 'Decision must be "approve" or "revision"' });
        }
        const plan = await Plan.findById(req.params.id);
        if (!plan) return res.status(404).json({ message: 'Plan not found' });

        plan.approvalStatus = decision === 'approve' ? 'Approved' : 'Revision Required';
        plan.status = decision === 'approve' ? 'Approved' : 'Revision Required';
        plan.managerFeedback = String(feedback || '').trim();
        if (decision === 'approve') {
            plan.approvedBy = req.user.id;
            plan.approvedAt = new Date();
        }
        await plan.save();
        res.json(plan);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
