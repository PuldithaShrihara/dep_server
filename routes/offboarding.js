const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const DocumentTemplate = require('../models/DocumentTemplate');
const GeneratedDocument = require('../models/GeneratedDocument');
const Organization = require('../models/Organization');
const { OffboardingRecord } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { triggerOffboardingApprovalWorkflow } = require('../services/hrmsWorkflowService');
const { renderTemplateString } = require('./documents');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware, requireHrAccess);

function computeOffboardingProgress(rec) {
    const tasks = rec.clearanceTasks || [];
    if (tasks.length === 0) return 0;
    const done = tasks.filter((t) => t.status === 'Cleared' || t.status === 'N/A').length;
    return Math.round((done / tasks.length) * 100);
}

router.get('/', async (req, res, next) => {
    try {
        const records = await OffboardingRecord.find()
            .populate('employeeId', 'fullName employeeCode department departmentName designation status')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ records });
    } catch (err) {
        next(err);
    }
});

// Submit resignation record (NEVER immediately deactivates user account!)
router.post('/', async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!mongoose.isValidObjectId(b.employeeId) || !b.resignationDate || !b.finalWorkingDate) {
            return res.status(400).json({ message: 'Valid employeeId, resignationDate, and finalWorkingDate are required' });
        }
        let emp = null;
        if (mongoose.connection.readyState === 1) {
            emp = await Employee.findById(b.employeeId).lean();
            if (!emp) return res.status(404).json({ message: 'Employee not found' });
        }

        const rec = await OffboardingRecord.create({
            organizationId: emp?.organizationId || req.user.organizationId || null,
            employeeId: b.employeeId,
            resignationDate: b.resignationDate,
            noticePeriodDays: Number(b.noticePeriodDays ?? 30),
            finalWorkingDate: b.finalWorkingDate,
            reason: String(b.reason || ''),
            approvalStatus: 'Pending Approval',
            status: 'Initiated'
        });

        await recordAudit({
            req,
            action: 'OFFBOARDING_INITIATED',
            module: 'offboarding',
            resourceType: 'OffboardingRecord',
            resourceId: rec._id,
            summary: `Initiated resignation/offboarding for ${emp?.fullName || b.employeeId} (account remains active until approved final working date)`
        });

        res.status(201).json(rec);
    } catch (err) {
        next(err);
    }
});

// Approve resignation -> generates clearance tasks, asset return, insurance removal, scheduled account deactivation
router.post('/:id/approve', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid offboarding id' });
        const rec = await OffboardingRecord.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Offboarding record not found' });

        const emp = await Employee.findById(rec.employeeId);
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        rec.approvalStatus = 'Approved';
        rec.approvedBy = req.user.id;
        rec.approvedAt = new Date();

        await triggerOffboardingApprovalWorkflow(rec, emp);

        // Prepare Resignation Acceptance & Service Letter drafts
        try {
            const org = (await Organization.findOne({ isDefault: true }).lean()) || { name: 'Organization' };
            const vars = {
                today: new Date().toISOString().slice(0, 10),
                company: org,
                employee: { ...emp.toObject(), finalWorkingDate: rec.finalWorkingDate }
            };
            const accTpl = await DocumentTemplate.findOne({ key: 'resignation_acceptance' }).lean();
            const svcTpl = await DocumentTemplate.findOne({ key: 'service_letter' }).lean();

            const accDoc = await GeneratedDocument.create({
                templateId: accTpl?._id || null,
                templateKey: 'resignation_acceptance',
                title: `Resignation Acceptance — ${emp.fullName}`,
                employeeId: emp._id,
                renderedHtml: renderTemplateString(accTpl?.htmlTemplate || '<h1>Resignation Acceptance</h1><p>Dear {{employee.fullName}}, final working date: {{employee.finalWorkingDate}}.</p>', vars),
                status: 'Draft',
                generatedBy: req.user.id
            });
            const svcDoc = await GeneratedDocument.create({
                templateId: svcTpl?._id || null,
                templateKey: 'service_letter',
                title: `Service Letter — ${emp.fullName}`,
                employeeId: emp._id,
                renderedHtml: renderTemplateString(svcTpl?.htmlTemplate || '<h1>Service Letter</h1><p>{{employee.fullName}} served at {{company.name}}.</p>', vars),
                status: 'Draft',
                generatedBy: req.user.id
            });
            rec.acceptanceLetterId = accDoc._id;
            rec.serviceLetterId = svcDoc._id;
            await rec.save();
        } catch {
            // Optional draft letter creation does not block offboarding approval
        }

        await recordAudit({
            req,
            action: 'OFFBOARDING_APPROVED',
            module: 'offboarding',
            resourceType: 'OffboardingRecord',
            resourceId: rec._id,
            summary: `Approved resignation for ${emp.fullName}; clearance & scheduled deactivation (${rec.finalWorkingDate}) created`
        });

        res.json(rec);
    } catch (err) {
        next(err);
    }
});

// Update clearance checklist, exit interview, asset return, insurance removal, settlement
router.patch('/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid offboarding id' });
        const rec = await OffboardingRecord.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Offboarding record not found' });

        const b = req.body || {};
        if (Array.isArray(b.clearanceTasks)) rec.clearanceTasks = b.clearanceTasks;
        if (b.assetReturnStatus) rec.assetReturnStatus = b.assetReturnStatus;
        if (b.insuranceRemovalStatus) rec.insuranceRemovalStatus = b.insuranceRemovalStatus;
        if (b.exitInterview) rec.exitInterview = { ...(rec.exitInterview || {}), ...b.exitInterview };
        if (b.finalSettlementStatus) rec.finalSettlementStatus = b.finalSettlementStatus;

        rec.progressPercent = computeOffboardingProgress(rec);
        if (b.status === 'Completed' || (rec.progressPercent === 100 && rec.finalSettlementStatus === 'Settled')) {
            rec.status = 'Completed';
            // Preserve historical employee record while marking Resigned
            await Employee.findByIdAndUpdate(rec.employeeId, {
                $set: { status: 'Resigned', employmentStatus: 'Resigned' },
                $push: {
                    employmentHistory: {
                        eventType: 'Resigned',
                        effectiveDate: rec.finalWorkingDate,
                        remarks: 'Exit clearance completed',
                        recordedBy: req.user.id,
                        recordedByName: req.user.fullName || req.user.username
                    }
                }
            });
        }
        await rec.save();
        res.json(rec);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
