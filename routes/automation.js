const express = require('express');
const ScheduledJob = require('../models/ScheduledJob');
const PlanTemplate = require('../models/PlanTemplate');
const { authMiddleware, requireAdmin, requireSystemAdmin } = require('../middleware/auth');
const { ensureDefaultJobs, runJobByKey } = require('../services/automationEngine');

const router = express.Router();

// External Render Cron trigger endpoint (authenticated via AUTOMATION_CRON_SECRET header or Admin JWT)
router.post('/tick', async (req, res, next) => {
    try {
        const cronSecret = process.env.AUTOMATION_CRON_SECRET;
        const provided = req.header('x-cron-secret');
        if (!cronSecret || provided !== cronSecret) {
            return res.status(401).json({ message: 'Invalid or missing cron secret' });
        }

        await ensureDefaultJobs();
        const jobs = await ScheduledJob.find({ isEnabled: true }).select('key').lean();
        const results = [];
        for (const j of jobs) {
            results.push(await runJobByKey(j.key));
        }
        res.json({ ok: true, results });
    } catch (err) {
        next(err);
    }
});

router.use(authMiddleware, requireAdmin);

router.get('/jobs', async (req, res, next) => {
    try {
        await ensureDefaultJobs();
        const jobs = await ScheduledJob.find().sort({ key: 1 }).lean();
        res.json({ jobs });
    } catch (err) {
        next(err);
    }
});

router.post('/jobs/:key/run', requireSystemAdmin, async (req, res, next) => {
    try {
        const result = await runJobByKey(req.params.key, { force: true });
        res.json(result);
    } catch (err) {
        next(err);
    }
});

router.patch('/jobs/:key', requireSystemAdmin, async (req, res, next) => {
    try {
        const { isEnabled, scheduleType } = req.body || {};
        const update = {};
        if (isEnabled !== undefined) update.isEnabled = Boolean(isEnabled);
        if (scheduleType !== undefined) update.scheduleType = scheduleType;

        const job = await ScheduledJob.findOneAndUpdate(
            { key: req.params.key },
            { $set: update },
            { returnDocument: 'after' }
        );
        if (!job) return res.status(404).json({ message: 'Job not found' });
        res.json(job);
    } catch (err) {
        next(err);
    }
});

router.get('/templates', async (req, res, next) => {
    try {
        const templates = await PlanTemplate.find().sort({ departmentName: 1 }).lean();
        res.json({ templates });
    } catch (err) {
        next(err);
    }
});

router.post('/templates', requireSystemAdmin, async (req, res, next) => {
    try {
        const body = req.body || {};
        if (!body.departmentId || !body.departmentName) {
            return res.status(400).json({ message: 'departmentId and departmentName are required' });
        }
        const tpl = await PlanTemplate.create({
            departmentId: body.departmentId,
            departmentName: String(body.departmentName).trim(),
            titlePattern: body.titlePattern || '{{department}} Monthly Plan — {{month}} {{year}}',
            description: String(body.description || ''),
            target: String(body.target || ''),
            defaultTasks: Array.isArray(body.defaultTasks) ? body.defaultTasks : [],
            isActive: body.isActive !== false,
            createdBy: req.user.id
        });
        res.status(201).json(tpl);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
