const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const { OnboardingRecord } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { triggerEmployeeOnboardingWorkflow } = require('../services/hrmsWorkflowService');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware, requireHrAccess);

function computeProgress(rec) {
    const tasks = rec.tasks || [];
    const docs = rec.requiredDocuments || [];
    const total = tasks.length + docs.length;
    if (total === 0) return 0;
    const doneTasks = tasks.filter((t) => t.status === 'Completed').length;
    const doneDocs = docs.filter((d) => d.submitted).length;
    return Math.round(((doneTasks + doneDocs) / total) * 100);
}

router.get('/', async (req, res, next) => {
    try {
        const records = await OnboardingRecord.find()
            .populate('employeeId', 'fullName employeeCode employeeId department departmentName designation joiningDate status')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ records });
    } catch (err) {
        next(err);
    }
});

router.post('/', async (req, res, next) => {
    try {
        const { employeeId } = req.body || {};
        if (!mongoose.isValidObjectId(employeeId)) return res.status(400).json({ message: 'Valid employeeId is required' });
        const emp = await Employee.findById(employeeId);
        if (!emp) return res.status(404).json({ message: 'Employee not found' });
        const { onboarding } = await triggerEmployeeOnboardingWorkflow(emp);
        res.status(201).json(onboarding);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid onboarding id' });
        const rec = await OnboardingRecord.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Onboarding record not found' });

        if (Array.isArray(req.body?.tasks)) rec.tasks = req.body.tasks;
        if (Array.isArray(req.body?.requiredDocuments)) rec.requiredDocuments = req.body.requiredDocuments;
        rec.progressPercent = computeProgress(rec);
        if (rec.progressPercent === 100 && rec.status !== 'Completed') {
            rec.status = 'Pending HR Approval';
        }
        await rec.save();
        res.json(rec);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/approve', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid onboarding id' });
        const rec = await OnboardingRecord.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Onboarding record not found' });

        rec.status = 'Completed';
        rec.progressPercent = 100;
        rec.hrApprovedBy = req.user.id;
        rec.hrApprovedAt = new Date();
        rec.approvalHistory.push({
            action: 'HR_APPROVED',
            actorName: req.user.fullName || req.user.username,
            note: String(req.body?.note || 'Onboarding approved and completed')
        });
        await rec.save();

        await recordAudit({
            req,
            action: 'ONBOARDING_APPROVED',
            module: 'onboarding',
            resourceType: 'OnboardingRecord',
            resourceId: rec._id,
            summary: `Approved onboarding completion for employee ${rec.employeeId}`
        });

        res.json(rec);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
