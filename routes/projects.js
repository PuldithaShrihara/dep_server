const express = require('express');
const mongoose = require('mongoose');
const Project = require('../models/Project');
const Task = require('../models/Task');
const { authMiddleware, requireNonReadOnly } = require('../middleware/auth');
const { escapeRegex } = require('../middleware/security');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware);

router.get('/', async (req, res, next) => {
    try {
        const { department, status, category, search } = req.query;
        const filter = { isArchived: { $ne: true } };
        if (req.user.department) filter.departmentName = req.user.department;
        else if (department && department !== 'all') filter.departmentName = department;
        if (status && status !== 'all') filter.status = status;
        if (category && category !== 'all') filter.category = category;
        if (search && String(search).trim()) {
            const rx = new RegExp(escapeRegex(String(search).trim()), 'i');
            filter.$or = [{ name: rx }, { code: rx }, { description: rx }];
        }

        const projects = await Project.find(filter).sort({ createdAt: -1 }).lean();
        const projectIds = projects.map((p) => p._id);

        const taskCounts = await Task.aggregate([
            { $match: { projectId: { $in: projectIds }, isArchived: { $ne: true } } },
            {
                $group: {
                    _id: '$projectId',
                    total: { $sum: 1 },
                    completed: { $sum: { $cond: [{ $eq: ['$status', 'Completed'] }, 1, 0] } }
                }
            }
        ]);
        const countMap = new Map(taskCounts.map((c) => [String(c._id), c]));

        const enriched = projects.map((p) => {
            const c = countMap.get(String(p._id)) || { total: 0, completed: 0 };
            return {
                ...p,
                taskStats: {
                    total: c.total,
                    completed: c.completed,
                    progressPercent: c.total > 0 ? Math.round((c.completed / c.total) * 100) : 0
                }
            };
        });

        res.json({ projects: enriched });
    } catch (err) {
        next(err);
    }
});

router.post('/', requireNonReadOnly, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.name || !String(b.name).trim()) {
            return res.status(400).json({ message: 'Project name is required' });
        }
        const deptName = req.user.department || String(b.departmentName || '').trim();
        const project = await Project.create({
            organizationId: req.user.organizationId || null,
            name: String(b.name).trim(),
            code: String(b.code || `PRJ-${Date.now().toString().slice(-4)}`).trim().toUpperCase(),
            category: String(b.category || 'General').trim(),
            departmentId: b.departmentId && mongoose.isValidObjectId(b.departmentId) ? b.departmentId : null,
            departmentName: deptName,
            description: String(b.description || ''),
            objectives: Array.isArray(b.objectives) ? b.objectives.filter(Boolean) : [],
            status: b.status || 'Active',
            priority: b.priority || 'Medium',
            startDate: String(b.startDate || ''),
            dueDate: String(b.dueDate || ''),
            managerUserId: req.user.id,
            managerName: b.managerName || req.user.fullName || req.user.username,
            memberNames: Array.isArray(b.memberNames) ? b.memberNames : [],
            milestones: Array.isArray(b.milestones) ? b.milestones : [],
            budget: Number(b.budget) || 0,
            createdBy: req.user.id
        });

        await recordAudit({
            req,
            action: 'PROJECT_CREATED',
            module: 'task_management',
            resourceType: 'Project',
            resourceId: project._id,
            summary: `Created project "${project.name}"`
        });

        res.status(201).json(project);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id', requireNonReadOnly, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid project id' });
        const project = await Project.findById(req.params.id);
        if (!project || project.isArchived) return res.status(404).json({ message: 'Project not found' });
        if (req.user.department && project.departmentName && project.departmentName !== req.user.department) {
            return res.status(403).json({ message: 'Access denied for this department project' });
        }

        const allowed = ['name', 'category', 'description', 'objectives', 'status', 'priority', 'startDate', 'dueDate', 'managerName', 'memberNames', 'milestones', 'budget'];
        for (const k of allowed) {
            if (req.body?.[k] !== undefined) project[k] = req.body[k];
        }
        await project.save();
        res.json(project);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id', requireNonReadOnly, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid project id' });
        const project = await Project.findByIdAndUpdate(req.params.id, { $set: { isArchived: true } }, { returnDocument: 'after' });
        if (!project) return res.status(404).json({ message: 'Project not found' });
        res.json({ message: 'Project archived' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
