const express = require('express');
const mongoose = require('mongoose');
const Department = require('../models/Department');
const Plan = require('../models/Plan');
const { authMiddleware, requireSystemAdmin } = require('../middleware/auth');
const { calculatePlanPercentage } = require('../utils/planProgress');
const { recordAudit } = require('../services/auditService');
const { getOrgScopeFilter, resolveUserOrgId } = require('../utils/orgScope');

const router = express.Router();

// Get all active (or archived if requested) departments with standardized progress
router.get('/', authMiddleware, async (req, res, next) => {
    try {
        const includeArchived = req.query.includeArchived === 'true';
        const orgFilter = await getOrgScopeFilter(req);
        const filter = { ...orgFilter, ...(includeArchived ? {} : { isArchived: { $ne: true } }) };

        const [departments, allPlans] = await Promise.all([
            Department.find(filter)
                .populate('headUserId', 'username fullName email')
                .populate('parentDepartmentId', 'name')
                .sort({ name: 1 })
                .lean(),
            Plan.find(
                { ...orgFilter, isArchived: { $ne: true }, isTemplate: { $ne: true } },
                'department tasks.product tasks.mainGoal tasks.description tasks.marketingChannel tasks.assets tasks.status tasks.done tasks._isSubtask tasks.mediaType rdMainTasks.title rdMainTasks.status rdMainTasks.isDone rdMainTasks.subtasks.title rdMainTasks.subtasks.status rdMainTasks.subtasks.isDone'
            ).lean()
        ]);

        const plansByDept = {};
        for (const plan of allPlans) {
            const deptId = String(plan.department);
            if (!plansByDept[deptId]) plansByDept[deptId] = [];
            plansByDept[deptId].push(plan);
        }

        for (const dept of departments) {
            const plans = plansByDept[String(dept._id)] || [];
            dept.planCount = plans.length;
            if (plans.length > 0) {
                const totalProgress = plans.reduce((sum, p) => sum + calculatePlanPercentage(p, dept.name), 0);
                dept.completionPercent = Math.round(totalProgress / plans.length);
            } else {
                dept.completionPercent = 0;
            }
        }

        res.json(departments);
    } catch (err) {
        next(err);
    }
});

// Phase 2.2: Configurable Department Management (Create / Edit / Archive without code changes)
router.post('/', authMiddleware, requireSystemAdmin, async (req, res, next) => {
    try {
        const {
            name,
            code = '',
            description = '',
            headUserId = null,
            headEmployeeId = null,
            parentDepartmentId = null,
            branchName = '',
            objectives = [],
            enabledModules = [],
            sheetType = 'generic'
        } = req.body || {};

        if (!name || !String(name).trim()) {
            return res.status(400).json({ message: 'Department name is required' });
        }

        const dept = await Department.create({
            organizationId: req.user.organizationId || null,
            name: String(name).trim(),
            code: String(code).trim().toUpperCase(),
            description: String(description).trim(),
            headUserId: headUserId && mongoose.isValidObjectId(headUserId) ? headUserId : null,
            headEmployeeId: headEmployeeId && mongoose.isValidObjectId(headEmployeeId) ? headEmployeeId : null,
            parentDepartmentId: parentDepartmentId && mongoose.isValidObjectId(parentDepartmentId) ? parentDepartmentId : null,
            branchName: String(branchName).trim(),
            objectives: Array.isArray(objectives) ? objectives.map((o) => String(o).trim()).filter(Boolean) : [],
            enabledModules: Array.isArray(enabledModules) ? enabledModules : [],
            sheetType: ['generic', 'marketing', 'finance', 'rnd', 'admin', 'production'].includes(sheetType)
                ? sheetType
                : 'generic',
            isArchived: false
        });

        await recordAudit({
            req,
            action: 'DEPARTMENT_CREATED',
            module: 'departments',
            resourceType: 'Department',
            resourceId: dept._id,
            summary: `Created department "${dept.name}"`
        });

        res.status(201).json(dept);
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'Department with this name already exists' });
        next(err);
    }
});

router.patch('/:id', authMiddleware, requireSystemAdmin, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid department id' });

        const dept = await Department.findById(req.params.id);
        if (!dept) return res.status(404).json({ message: 'Department not found' });

        const {
            name,
            code,
            description,
            headUserId,
            headEmployeeId,
            parentDepartmentId,
            branchName,
            objectives,
            enabledModules,
            sheetType,
            isArchived
        } = req.body || {};

        if (name !== undefined && String(name).trim()) dept.name = String(name).trim();
        if (code !== undefined) dept.code = String(code).trim().toUpperCase();
        if (description !== undefined) dept.description = String(description).trim();
        if (headUserId !== undefined) dept.headUserId = headUserId && mongoose.isValidObjectId(headUserId) ? headUserId : null;
        if (headEmployeeId !== undefined) dept.headEmployeeId = headEmployeeId && mongoose.isValidObjectId(headEmployeeId) ? headEmployeeId : null;
        if (parentDepartmentId !== undefined) {
            if (String(parentDepartmentId) === String(dept._id)) {
                return res.status(400).json({ message: 'Department cannot be its own parent' });
            }
            dept.parentDepartmentId = parentDepartmentId && mongoose.isValidObjectId(parentDepartmentId) ? parentDepartmentId : null;
        }
        if (branchName !== undefined) dept.branchName = String(branchName).trim();
        if (objectives !== undefined && Array.isArray(objectives)) {
            dept.objectives = objectives.map((o) => String(o).trim()).filter(Boolean);
        }
        if (enabledModules !== undefined && Array.isArray(enabledModules)) {
            dept.enabledModules = enabledModules;
        }
        if (sheetType !== undefined && ['generic', 'marketing', 'finance', 'rnd', 'admin', 'production'].includes(sheetType)) {
            dept.sheetType = sheetType;
        }
        if (isArchived !== undefined) dept.isArchived = Boolean(isArchived);

        await dept.save();
        await recordAudit({
            req,
            action: 'DEPARTMENT_UPDATED',
            module: 'departments',
            resourceType: 'Department',
            resourceId: dept._id,
            summary: `Updated department "${dept.name}" (archived: ${dept.isArchived})`
        });

        res.json(dept);
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'Department name already exists' });
        next(err);
    }
});

// Archive department safely (never hard-deletes historical plans)
router.delete('/:id', authMiddleware, requireSystemAdmin, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid department id' });
        const dept = await Department.findByIdAndUpdate(
            req.params.id,
            { $set: { isArchived: true } },
            { new: true }
        );
        if (!dept) return res.status(404).json({ message: 'Department not found' });

        await recordAudit({
            req,
            action: 'DEPARTMENT_ARCHIVED',
            module: 'departments',
            resourceType: 'Department',
            resourceId: dept._id,
            summary: `Archived department "${dept.name}"`
        });

        res.json({ message: 'Department archived', department: dept });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
