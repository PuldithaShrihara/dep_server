const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const Organization = require('../models/Organization');
const { JobVacancy, Candidate } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { triggerEmployeeOnboardingWorkflow, addMonthsIso } = require('../services/hrmsWorkflowService');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware, requireHrAccess);

router.get('/vacancies', async (req, res, next) => {
    try {
        const [vacancies, org] = await Promise.all([
            JobVacancy.find().sort({ createdAt: -1 }).lean(),
            Organization.findOne({ isDefault: true }).select('settings.recruitmentStages').lean()
        ]);
        res.json({
            vacancies,
            stages: org?.settings?.recruitmentStages || [
                'Application Received', 'Under Review', 'Shortlisted', 'Interview Scheduled',
                'Interview Completed', 'Selected', 'Offer Issued', 'Offer Accepted', 'Employee Onboarding'
            ]
        });
    } catch (err) {
        next(err);
    }
});

router.post('/vacancies', async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.title || !b.departmentName) return res.status(400).json({ message: 'Vacancy title and department are required' });
        const vacancy = await JobVacancy.create({
            organizationId: req.user.organizationId || null,
            title: String(b.title).trim(),
            departmentName: String(b.departmentName).trim(),
            branchName: String(b.branchName || 'Head Office').trim(),
            employmentType: b.employmentType || 'Full-Time',
            positions: Number(b.positions) || 1,
            description: String(b.description || ''),
            requirements: Array.isArray(b.requirements) ? b.requirements.filter(Boolean) : [],
            status: b.status || 'Open',
            closingDate: String(b.closingDate || ''),
            hiringManagerName: String(b.hiringManagerName || ''),
            createdBy: req.user.id
        });
        res.status(201).json(vacancy);
    } catch (err) {
        next(err);
    }
});

router.patch('/vacancies/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid vacancy id' });
        const doc = await JobVacancy.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after' });
        if (!doc) return res.status(404).json({ message: 'Vacancy not found' });
        res.json(doc);
    } catch (err) {
        next(err);
    }
});

router.get('/candidates', async (req, res, next) => {
    try {
        const filter = { isArchived: { $ne: true } };
        if (req.query.vacancyId && mongoose.isValidObjectId(req.query.vacancyId)) filter.vacancyId = req.query.vacancyId;
        if (req.query.stage && req.query.stage !== 'all') filter.stage = req.query.stage;
        const candidates = await Candidate.find(filter)
            .populate('vacancyId', 'title departmentName branchName')
            .populate('convertedEmployeeId', 'employeeCode fullName status')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ candidates });
    } catch (err) {
        next(err);
    }
});

router.post('/candidates', async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.vacancyId || !mongoose.isValidObjectId(b.vacancyId)) return res.status(400).json({ message: 'Valid vacancyId is required' });
        if (!b.fullName || !String(b.fullName).trim()) return res.status(400).json({ message: 'Candidate full name is required' });
        const candidate = await Candidate.create({
            organizationId: req.user.organizationId || null,
            vacancyId: b.vacancyId,
            fullName: String(b.fullName).trim(),
            email: String(b.email || '').trim().toLowerCase(),
            phone: String(b.phone || '').trim(),
            nic: String(b.nic || '').trim().toUpperCase(),
            source: String(b.source || 'Direct').trim(),
            applicationDate: b.applicationDate || new Date().toISOString().slice(0, 10),
            cvFileId: b.cvFileId && mongoose.isValidObjectId(b.cvFileId) ? b.cvFileId : null,
            stage: b.stage || 'Application Received'
        });
        res.status(201).json(candidate);
    } catch (err) {
        next(err);
    }
});

router.patch('/candidates/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid candidate id' });
        const candidate = await Candidate.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after' });
        if (!candidate) return res.status(404).json({ message: 'Candidate not found' });
        res.json(candidate);
    } catch (err) {
        next(err);
    }
});

router.post('/candidates/:id/interviews', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid candidate id' });
        const candidate = await Candidate.findById(req.params.id);
        if (!candidate) return res.status(404).json({ message: 'Candidate not found' });
        const b = req.body || {};
        candidate.interviews.push({
            round: b.round || `Round ${candidate.interviews.length + 1}`,
            scheduledAt: b.scheduledAt || '',
            panelMembers: Array.isArray(b.panelMembers) ? b.panelMembers : String(b.panelMembers || '').split(',').map((s) => s.trim()).filter(Boolean),
            locationOrLink: b.locationOrLink || '',
            feedback: b.feedback || '',
            score: b.score !== undefined && b.score !== '' ? Number(b.score) : null,
            recommendation: b.recommendation || 'Pending'
        });
        if (['Application Received', 'Under Review', 'Shortlisted'].includes(candidate.stage)) {
            candidate.stage = 'Interview Scheduled';
        }
        await candidate.save();
        res.status(201).json(candidate);
    } catch (err) {
        next(err);
    }
});

// Cross-module conversion: Accepted Candidate -> Central Employee Master -> Onboarding + Probation + Leave Balances (no duplication!)
router.post('/candidates/:id/convert', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid candidate id' });
        const candidate = await Candidate.findById(req.params.id).populate('vacancyId');
        if (!candidate) return res.status(404).json({ message: 'Candidate not found' });
        if (candidate.convertedEmployeeId) {
            return res.status(409).json({ message: 'Candidate has already been converted to an employee record' });
        }

        if (candidate.nic) {
            const existing = await Employee.findOne({ nic: candidate.nic }).lean();
            if (existing) {
                return res.status(409).json({ message: `Employee with NIC ${candidate.nic} already exists (${existing.employeeCode || existing.employeeId})` });
            }
        }

        const joiningDate = req.body?.joiningDate || candidate.offerDetails?.proposedJoiningDate || new Date().toISOString().slice(0, 10);
        const probationMonths = Number(req.body?.probationMonths ?? 6);
        const code = `EMP-${Date.now().toString().slice(-5)}`;
        const deptName = candidate.vacancyId?.departmentName || req.body?.department || '';
        const designation = candidate.offerDetails?.designation || candidate.vacancyId?.title || '';

        const employee = await Employee.create({
            organizationId: candidate.organizationId || req.user.organizationId || null,
            employeeId: code,
            employeeCode: code,
            fullName: candidate.fullName,
            nic: candidate.nic || undefined,
            email: candidate.email || '',
            phone: candidate.phone || '',
            department: deptName,
            departmentName: deptName,
            branchName: candidate.vacancyId?.branchName || 'Head Office',
            designation,
            joiningDate,
            probationMonths,
            probationEndDate: addMonthsIso(joiningDate, probationMonths),
            status: 'Probation',
            employmentStatus: 'Probation',
            employmentHistory: [{
                eventType: 'Joined',
                effectiveDate: joiningDate,
                toDepartment: deptName,
                toDesignation: designation,
                remarks: `Converted from Recruitment Candidate (${candidate.vacancyId?.title || 'Vacancy'})`,
                recordedBy: req.user.id,
                recordedByName: req.user.fullName || req.user.username
            }],
            createdBy: req.user.id
        });

        const workflow = await triggerEmployeeOnboardingWorkflow(employee, { candidateId: candidate._id });

        candidate.convertedEmployeeId = employee._id;
        candidate.stage = 'Employee Onboarding';
        if (!candidate.offerDetails?.acceptedAt) {
            candidate.offerDetails = { ...(candidate.offerDetails || {}), acceptedAt: new Date() };
        }
        await candidate.save();

        await recordAudit({
            req,
            action: 'CANDIDATE_CONVERTED_TO_EMPLOYEE',
            module: 'recruitment',
            resourceType: 'Employee',
            resourceId: employee._id,
            summary: `Converted candidate ${candidate.fullName} into Employee ${code} and initialized onboarding & probation`
        });

        res.status(201).json({
            employee,
            onboarding: workflow.onboarding,
            probation: workflow.probation,
            candidate
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
