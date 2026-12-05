const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const { PerformanceCycle, PerformanceReview } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { canAccessHrArea, isDepartmentHeadRole } = require('../utils/roles');

const router = express.Router();
router.use(authMiddleware);

router.get('/cycles', async (req, res, next) => {
    try {
        const cycles = await PerformanceCycle.find().sort({ periodStart: -1 }).lean();
        res.json({ cycles });
    } catch (err) {
        next(err);
    }
});

router.post('/cycles', requireHrAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.name || !b.periodStart || !b.periodEnd) {
            return res.status(400).json({ message: 'Cycle name, periodStart, and periodEnd are required' });
        }
        const cycle = await PerformanceCycle.create({
            organizationId: req.user.organizationId || null,
            name: String(b.name).trim(),
            periodStart: b.periodStart,
            periodEnd: b.periodEnd,
            ratingScaleMax: Number(b.ratingScaleMax) || 5,
            criteria: Array.isArray(b.criteria) ? b.criteria : [],
            status: b.status || 'Active'
        });
        res.status(201).json(cycle);
    } catch (err) {
        next(err);
    }
});

router.get('/reviews', async (req, res, next) => {
    try {
        const filter = {};
        if (req.query.cycleId && mongoose.isValidObjectId(req.query.cycleId)) filter.cycleId = req.query.cycleId;

        if (canAccessHrArea(req.user)) {
            if (req.query.department && req.query.department !== 'all') filter.departmentName = req.query.department;
        } else if (isDepartmentHeadRole(req.user.role) && req.user.department) {
            filter.departmentName = req.user.department;
        } else if (req.user.employeeId) {
            filter.employeeId = req.user.employeeId;
        } else {
            return res.json({ reviews: [] });
        }

        const reviews = await PerformanceReview.find(filter)
            .populate('cycleId', 'name periodStart periodEnd ratingScaleMax criteria')
            .populate('employeeId', 'fullName employeeCode department departmentName designation')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ reviews });
    } catch (err) {
        next(err);
    }
});

router.post('/reviews', requireHrAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!mongoose.isValidObjectId(b.cycleId) || !mongoose.isValidObjectId(b.employeeId)) {
            return res.status(400).json({ message: 'Valid cycleId and employeeId are required' });
        }
        const emp = await Employee.findById(b.employeeId).lean();
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const review = await PerformanceReview.create({
            organizationId: emp.organizationId || null,
            cycleId: b.cycleId,
            employeeId: b.employeeId,
            departmentName: emp.department || emp.departmentName || '',
            objectives: Array.isArray(b.objectives) ? b.objectives : [],
            developmentGoals: Array.isArray(b.developmentGoals) ? b.developmentGoals : [],
            status: 'Self Review'
        });
        res.status(201).json(review);
    } catch (err) {
        next(err);
    }
});

router.patch('/reviews/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid review id' });
        const review = await PerformanceReview.findById(req.params.id);
        if (!review) return res.status(404).json({ message: 'Performance review not found' });

        const isHr = canAccessHrArea(req.user);
        const isMgr = isDepartmentHeadRole(req.user.role) && (!req.user.department || req.user.department === review.departmentName);
        const isSelf = req.user.employeeId && String(req.user.employeeId) === String(review.employeeId);

        if (!isHr && !isMgr && !isSelf) return res.status(403).json({ message: 'Access denied' });

        const b = req.body || {};
        if ((isSelf || isHr) && b.selfEvaluation) {
            review.selfEvaluation = { ...b.selfEvaluation, submittedAt: new Date() };
            if (review.status === 'Self Review') review.status = 'Supervisor Review';
        }
        if ((isMgr || isHr) && b.supervisorEvaluation) {
            review.supervisorEvaluation = {
                ...b.supervisorEvaluation,
                evaluatorName: b.supervisorEvaluation.evaluatorName || req.user.fullName || req.user.username,
                submittedAt: new Date()
            };
            if (review.status === 'Supervisor Review') review.status = 'HR Review';
        }
        if (isHr && b.hrEvaluation) {
            review.hrEvaluation = {
                ...b.hrEvaluation,
                evaluatorName: b.hrEvaluation.evaluatorName || req.user.fullName || req.user.username,
                submittedAt: new Date()
            };
            review.status = 'Completed';
        }
        if ((isMgr || isHr) && Array.isArray(b.objectives)) review.objectives = b.objectives;
        if ((isMgr || isHr) && Array.isArray(b.developmentGoals)) review.developmentGoals = b.developmentGoals;
        if (isHr && b.pipRequired !== undefined) review.pipRequired = Boolean(b.pipRequired);
        if (isHr && b.pipPlan !== undefined) review.pipPlan = b.pipPlan;

        await review.save();
        res.json(review);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
