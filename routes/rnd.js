const express = require('express');
const mongoose = require('mongoose');
const RdProject = require('../models/RdProject');
const { authMiddleware, requireNonReadOnly } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware);

function assertRdAccess(req, res, next) {
    if (req.user.department && req.user.department !== 'R&D') {
        return res.status(403).json({ message: 'R&D department authorization required' });
    }
    next();
}

router.get('/projects', async (req, res, next) => {
    try {
        const filter = { isArchived: { $ne: true } };
        if (req.query.stage && req.query.stage !== 'all') filter.stage = req.query.stage;
        if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
        const projects = await RdProject.find(filter).sort({ createdAt: -1 }).lean();

        const totalCost = projects.reduce((s, p) => s + (p.actualCost || 0), 0);
        const totalExperiments = projects.reduce((s, p) => s + (p.experiments?.length || 0), 0);
        const passedExperiments = projects.reduce(
            (s, p) => s + (p.experiments || []).filter((e) => e.outcome === 'Pass').length,
            0
        );

        res.json({
            projects,
            summary: {
                totalProjects: projects.length,
                activeProjects: projects.filter((p) => p.status === 'Active').length,
                launchedProjects: projects.filter((p) => p.stage === 'Launched' || p.status === 'Completed').length,
                totalExperiments,
                passRate: totalExperiments > 0 ? Math.round((passedExperiments / totalExperiments) * 100) : 0,
                totalCost
            }
        });
    } catch (err) {
        next(err);
    }
});

router.post('/projects', requireNonReadOnly, assertRdAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.name || !String(b.name).trim()) return res.status(400).json({ message: 'Project name is required' });
        const project = await RdProject.create({
            organizationId: req.user.organizationId || null,
            projectCode: String(b.projectCode || `RD-${Date.now().toString().slice(-4)}`).trim().toUpperCase(),
            name: String(b.name).trim(),
            productLine: String(b.productLine || '').trim(),
            objectives: String(b.objectives || ''),
            stage: b.stage || 'Ideation',
            status: b.status || 'Active',
            leadName: String(b.leadName || req.user.fullName || req.user.username),
            teamMembers: Array.isArray(b.teamMembers) ? b.teamMembers : [],
            startDate: String(b.startDate || ''),
            targetLaunchDate: String(b.targetLaunchDate || ''),
            budget: Number(b.budget) || 0,
            actualCost: Number(b.actualCost) || 0,
            milestones: Array.isArray(b.milestones) ? b.milestones : [],
            launchChecklist: [
                { item: 'Formula & stability QA sign-off', done: false, owner: '' },
                { item: 'Packaging & labeling compliance', done: false, owner: '' },
                { item: 'Production trial batch verified', done: false, owner: '' }
            ],
            createdBy: req.user.id
        });
        await recordAudit({ req, action: 'RD_PROJECT_CREATED', module: 'rnd', resourceType: 'RdProject', resourceId: project._id, summary: `Created R&D project ${project.name}` });
        res.status(201).json(project);
    } catch (err) {
        next(err);
    }
});

router.patch('/projects/:id', requireNonReadOnly, assertRdAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid project id' });
        const project = await RdProject.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true });
        if (!project) return res.status(404).json({ message: 'R&D project not found' });
        res.json(project);
    } catch (err) {
        next(err);
    }
});

router.post('/projects/:id/experiments', requireNonReadOnly, assertRdAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid project id' });
        const project = await RdProject.findById(req.params.id);
        if (!project) return res.status(404).json({ message: 'R&D project not found' });
        const b = req.body || {};
        if (!b.title) return res.status(400).json({ message: 'Experiment title is required' });
        project.experiments.push({
            code: b.code || `EXP-${(project.experiments.length + 1).toString().padStart(2, '0')}`,
            title: String(b.title).trim(),
            hypothesis: String(b.hypothesis || ''),
            conductedBy: String(b.conductedBy || req.user.fullName || req.user.username),
            conductedDate: b.conductedDate || new Date().toISOString().slice(0, 10),
            sampleBatchNo: String(b.sampleBatchNo || ''),
            testParameters: String(b.testParameters || ''),
            testResult: String(b.testResult || ''),
            qualityScore: b.qualityScore !== undefined && b.qualityScore !== '' ? Number(b.qualityScore) : null,
            outcome: b.outcome || 'Pending',
            notes: String(b.notes || '')
        });
        await project.save();
        res.status(201).json(project);
    } catch (err) {
        next(err);
    }
});

router.post('/projects/:id/versions', requireNonReadOnly, assertRdAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid project id' });
        const project = await RdProject.findById(req.params.id);
        if (!project) return res.status(404).json({ message: 'R&D project not found' });
        const b = req.body || {};
        project.versions.push({
            version: String(b.version || `v${project.versions.length + 1}.0`),
            summary: String(b.summary || ''),
            formulaChanges: String(b.formulaChanges || ''),
            qualityStatus: b.qualityStatus || 'Draft',
            approvedBy: b.qualityStatus === 'Approved' ? (req.user.fullName || req.user.username) : ''
        });
        await project.save();
        res.status(201).json(project);
    } catch (err) {
        next(err);
    }
});

router.post('/projects/:id/approve', requireNonReadOnly, assertRdAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid project id' });
        const { approvalStatus = 'Approved', qualitySummary } = req.body || {};
        const project = await RdProject.findById(req.params.id);
        if (!project) return res.status(404).json({ message: 'R&D project not found' });
        project.approvalStatus = approvalStatus;
        if (approvalStatus === 'Approved') {
            project.approvedBy = req.user.id;
            project.approvedAt = new Date();
            project.status = 'Approved';
        }
        if (qualitySummary !== undefined) project.qualitySummary = String(qualitySummary);
        await project.save();
        res.json(project);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
