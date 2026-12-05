const express = require('express');
const mongoose = require('mongoose');
const { InsurancePolicy, InsuranceClaim } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware, requireHrAccess);

router.get('/policies', async (req, res, next) => {
    try {
        const policies = await InsurancePolicy.find()
            .populate('enrolledEmployees.employeeId', 'fullName employeeCode department departmentName status')
            .sort({ expiryDate: 1 })
            .lean();
        res.json({ policies });
    } catch (err) {
        next(err);
    }
});

router.post('/policies', async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.providerName || !b.policyNumber || !b.startDate || !b.expiryDate) {
            return res.status(400).json({ message: 'Provider, policy number, start date, and expiry date are required' });
        }
        const policy = await InsurancePolicy.create({
            organizationId: req.user.organizationId || null,
            providerName: String(b.providerName).trim(),
            providerContact: String(b.providerContact || '').trim(),
            policyNumber: String(b.policyNumber).trim(),
            policyType: b.policyType || 'Life Insurance',
            coverageDetails: String(b.coverageDetails || ''),
            startDate: b.startDate,
            expiryDate: b.expiryDate,
            annualPremium: Number(b.annualPremium) || 0,
            status: 'Active'
        });
        await recordAudit({ req, action: 'INSURANCE_POLICY_CREATED', module: 'insurance', resourceType: 'InsurancePolicy', resourceId: policy._id, summary: `Created policy ${policy.policyNumber} (${policy.providerName})` });
        res.status(201).json(policy);
    } catch (err) {
        next(err);
    }
});

router.post('/policies/:id/enroll', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid policy id' });
        const { employeeId, monthlyPremium = 0 } = req.body || {};
        if (!mongoose.isValidObjectId(employeeId)) return res.status(400).json({ message: 'Valid employeeId is required' });

        const policy = await InsurancePolicy.findById(req.params.id);
        if (!policy) return res.status(404).json({ message: 'Policy not found' });

        const exists = policy.enrolledEmployees.find((e) => String(e.employeeId) === String(employeeId) && e.status !== 'Removed');
        if (exists) return res.status(409).json({ message: 'Employee is already enrolled in this policy' });

        policy.enrolledEmployees.push({
            employeeId,
            enrolledDate: new Date().toISOString().slice(0, 10),
            status: 'Enrolled',
            monthlyPremium: Number(monthlyPremium) || 0
        });
        await policy.save();
        res.status(201).json(policy);
    } catch (err) {
        next(err);
    }
});

router.patch('/policies/:id/remove-member/:employeeId', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid policy id' });
        const policy = await InsurancePolicy.findById(req.params.id);
        if (!policy) return res.status(404).json({ message: 'Policy not found' });

        const member = policy.enrolledEmployees.find((e) => String(e.employeeId) === String(req.params.employeeId));
        if (!member) return res.status(404).json({ message: 'Enrolled employee not found' });
        member.status = 'Removed';
        member.removedDate = new Date().toISOString().slice(0, 10);
        await policy.save();
        res.json(policy);
    } catch (err) {
        next(err);
    }
});

router.post('/policies/:id/renew', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid policy id' });
        const { newExpiryDate, premium, notes = '' } = req.body || {};
        if (!newExpiryDate) return res.status(400).json({ message: 'newExpiryDate is required' });
        const policy = await InsurancePolicy.findById(req.params.id);
        if (!policy) return res.status(404).json({ message: 'Policy not found' });

        policy.renewalHistory.push({
            renewedDate: new Date().toISOString().slice(0, 10),
            newExpiryDate,
            premium: Number(premium ?? policy.annualPremium),
            notes
        });
        policy.expiryDate = newExpiryDate;
        if (premium !== undefined) policy.annualPremium = Number(premium);
        policy.status = 'Active';
        await policy.save();
        res.json(policy);
    } catch (err) {
        next(err);
    }
});

router.get('/claims', async (req, res, next) => {
    try {
        const claims = await InsuranceClaim.find()
            .populate('policyId', 'policyNumber providerName policyType')
            .populate('employeeId', 'fullName employeeCode department departmentName')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ claims });
    } catch (err) {
        next(err);
    }
});

router.post('/claims', async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!mongoose.isValidObjectId(b.policyId) || !mongoose.isValidObjectId(b.employeeId)) {
            return res.status(400).json({ message: 'Valid policyId and employeeId are required' });
        }
        const claim = await InsuranceClaim.create({
            organizationId: req.user.organizationId || null,
            policyId: b.policyId,
            employeeId: b.employeeId,
            claimNumber: b.claimNumber || `CLM-${Date.now().toString().slice(-5)}`,
            claimDate: b.claimDate || new Date().toISOString().slice(0, 10),
            incidentDescription: String(b.incidentDescription || '').trim(),
            claimedAmount: Number(b.claimedAmount) || 0,
            status: 'Submitted',
            remarks: String(b.remarks || '')
        });
        res.status(201).json(claim);
    } catch (err) {
        next(err);
    }
});

router.patch('/claims/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid claim id' });
        const claim = await InsuranceClaim.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after' });
        if (!claim) return res.status(404).json({ message: 'Claim not found' });
        res.json(claim);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
