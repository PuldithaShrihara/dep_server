const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const DocumentTemplate = require('../models/DocumentTemplate');
const GeneratedDocument = require('../models/GeneratedDocument');
const Organization = require('../models/Organization');
const { ProbationReview } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { canAccessHrArea, isDepartmentHeadRole } = require('../utils/roles');
const { addMonthsIso } = require('../services/hrmsWorkflowService');
const { renderTemplateString } = require('./documents');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware);

router.get('/', async (req, res, next) => {
    try {
        if (!canAccessHrArea(req.user) && !isDepartmentHeadRole(req.user.role)) {
            return res.status(403).json({ message: 'HR or Manager access required' });
        }
        const reviews = await ProbationReview.find()
            .populate('employeeId', 'fullName employeeCode department departmentName designation joiningDate status')
            .sort({ expectedEndDate: 1 })
            .lean();

        const filtered = (!canAccessHrArea(req.user) && req.user.department)
            ? reviews.filter((r) => (r.employeeId?.department || r.employeeId?.departmentName) === req.user.department)
            : reviews;

        res.json({ reviews: filtered });
    } catch (err) {
        next(err);
    }
});

router.post('/', requireHrAccess, async (req, res, next) => {
    try {
        const { employeeId, startDate, periodMonths = 6, supervisorName = '' } = req.body || {};
        if (!mongoose.isValidObjectId(employeeId)) return res.status(400).json({ message: 'Valid employeeId is required' });
        const emp = await Employee.findById(employeeId).lean();
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const sDate = startDate || emp.joiningDate || new Date().toISOString().slice(0, 10);
        const rec = await ProbationReview.create({
            organizationId: emp.organizationId || null,
            employeeId,
            startDate: sDate,
            periodMonths: Number(periodMonths),
            expectedEndDate: addMonthsIso(sDate, periodMonths),
            supervisorName,
            status: 'Active'
        });
        res.status(201).json(rec);
    } catch (err) {
        next(err);
    }
});

// Supervisor / HR Feedback & Milestone Updates
router.patch('/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid probation id' });
        if (!canAccessHrArea(req.user) && !isDepartmentHeadRole(req.user.role)) {
            return res.status(403).json({ message: 'Supervisor or HR access required' });
        }
        const rec = await ProbationReview.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Probation record not found' });

        const b = req.body || {};
        if (b.supervisorFeedback !== undefined) rec.supervisorFeedback = b.supervisorFeedback;
        if (b.supervisorRating !== undefined) rec.supervisorRating = b.supervisorRating;
        if (b.supervisorRecommendation !== undefined) rec.supervisorRecommendation = b.supervisorRecommendation;
        if (b.supervisorName !== undefined) rec.supervisorName = b.supervisorName;
        if (Array.isArray(b.milestones)) rec.milestones = b.milestones;
        if (canAccessHrArea(req.user) && b.hrFeedback !== undefined) rec.hrFeedback = b.hrFeedback;

        await rec.save();
        res.json(rec);
    } catch (err) {
        next(err);
    }
});

// Extend probation period
router.post('/:id/extend', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid probation id' });
        const { newEndDate, reason = '' } = req.body || {};
        if (!newEndDate) return res.status(400).json({ message: 'newEndDate is required' });

        const rec = await ProbationReview.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Probation record not found' });

        rec.extensionHistory.push({
            previousEndDate: rec.expectedEndDate,
            newEndDate,
            reason,
            decidedBy: req.user.fullName || req.user.username
        });
        rec.expectedEndDate = newEndDate;
        rec.status = 'Extended';
        await rec.save();

        await Employee.findByIdAndUpdate(rec.employeeId, {
            $set: { probationEndDate: newEndDate },
            $push: {
                employmentHistory: {
                    eventType: 'Probation Extended',
                    effectiveDate: new Date().toISOString().slice(0, 10),
                    remarks: `Probation extended to ${newEndDate}: ${reason}`,
                    recordedBy: req.user.id,
                    recordedByName: req.user.fullName || req.user.username
                }
            }
        });

        res.json(rec);
    } catch (err) {
        next(err);
    }
});

// Cross-module Confirmation Approval -> Updates Employee to Confirmed + Generates Confirmation Letter ONLY after approval!
router.post('/:id/confirm', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid probation id' });
        const rec = await ProbationReview.findById(req.params.id);
        if (!rec) return res.status(404).json({ message: 'Probation record not found' });

        const emp = await Employee.findById(rec.employeeId);
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const confirmDate = req.body?.confirmationDate || new Date().toISOString().slice(0, 10);
        rec.status = 'Confirmed';
        rec.hrFeedback = req.body?.hrFeedback || rec.hrFeedback;
        rec.confirmedBy = req.user.id;
        rec.confirmedAt = new Date();

        // Update centralized Employee master
        emp.status = 'Confirmed';
        emp.employmentStatus = 'Confirmed';
        emp.confirmationDate = confirmDate;
        emp.employmentHistory.push({
            eventType: 'Confirmed',
            effectiveDate: confirmDate,
            toDepartment: emp.department || emp.departmentName,
            toDesignation: emp.designation,
            remarks: 'Probation successfully completed and confirmed by HR',
            recordedBy: req.user.id,
            recordedByName: req.user.fullName || req.user.username
        });
        await emp.save();

        // Generate Confirmation Letter document from approved template
        let confirmationDoc = null;
        try {
            const tpl = await DocumentTemplate.findOne({ key: 'confirmation_letter' }).lean();
            const org = (await Organization.findOne({ isDefault: true }).lean()) || { name: 'Organization' };
            const html = renderTemplateString(
                tpl?.htmlTemplate || '<h1>Confirmation of Employment</h1><p>Dear {{employee.fullName}}, your employment as {{employee.designation}} at {{company.name}} is confirmed effective {{today}}.</p>',
                { today: confirmDate, company: org, employee: emp.toObject() }
            );
            confirmationDoc = await GeneratedDocument.create({
                templateId: tpl?._id || null,
                templateKey: 'confirmation_letter',
                title: `Confirmation Letter — ${emp.fullName}`,
                employeeId: emp._id,
                renderedHtml: html,
                status: 'Approved',
                generatedBy: req.user.id,
                approvedBy: req.user.id,
                approvedAt: new Date()
            });
            rec.confirmationDocumentId = confirmationDoc._id;
        } catch {
            // Document generation failure does not roll back confirmation
        }

        await rec.save();

        await recordAudit({
            req,
            action: 'EMPLOYEE_CONFIRMED',
            module: 'probation',
            resourceType: 'Employee',
            resourceId: emp._id,
            summary: `Confirmed employee ${emp.fullName} after probation approval`
        });

        res.json({ probation: rec, employee: emp, confirmationDocument: confirmationDoc });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
