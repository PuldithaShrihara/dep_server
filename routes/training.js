const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const { TrainingProgram } = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

router.get('/', async (req, res, next) => {
    try {
        const programs = await TrainingProgram.find()
            .populate('enrollments.employeeId', 'fullName employeeCode department departmentName')
            .sort({ startDate: -1, createdAt: -1 })
            .lean();
        res.json({ programs });
    } catch (err) {
        next(err);
    }
});

router.post('/', requireHrAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.title || !String(b.title).trim()) return res.status(400).json({ message: 'Training title is required' });
        const program = await TrainingProgram.create({
            organizationId: req.user.organizationId || null,
            title: String(b.title).trim(),
            category: String(b.category || 'Technical').trim(),
            provider: String(b.provider || 'Internal').trim(),
            objectives: String(b.objectives || ''),
            startDate: String(b.startDate || ''),
            endDate: String(b.endDate || ''),
            location: String(b.location || ''),
            cost: Number(b.cost) || 0,
            skillTargeted: String(b.skillTargeted || '').trim(),
            status: b.status || 'Scheduled',
            enrollments: Array.isArray(b.employeeIds)
                ? b.employeeIds.filter((id) => mongoose.isValidObjectId(id)).map((employeeId) => ({ employeeId }))
                : []
        });
        res.status(201).json(program);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/enroll', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid training id' });
        const { employeeId } = req.body || {};
        if (!mongoose.isValidObjectId(employeeId)) return res.status(400).json({ message: 'Valid employeeId is required' });
        const program = await TrainingProgram.findById(req.params.id);
        if (!program) return res.status(404).json({ message: 'Training program not found' });

        if (!program.enrollments.some((e) => String(e.employeeId) === String(employeeId))) {
            program.enrollments.push({ employeeId, attendanceStatus: 'Enrolled' });
            await program.save();
        }
        res.json(program);
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/enrollments/:employeeId', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid training id' });
        const program = await TrainingProgram.findById(req.params.id);
        if (!program) return res.status(404).json({ message: 'Training program not found' });

        const enrollment = program.enrollments.find((e) => String(e.employeeId) === String(req.params.employeeId));
        if (!enrollment) return res.status(404).json({ message: 'Enrollment not found' });

        const b = req.body || {};
        if (b.attendanceStatus) enrollment.attendanceStatus = b.attendanceStatus;
        if (b.evaluationScore !== undefined) enrollment.evaluationScore = Number(b.evaluationScore);
        if (b.feedback !== undefined) enrollment.feedback = String(b.feedback);
        if (b.certificateIssued !== undefined) enrollment.certificateIssued = Boolean(b.certificateIssued);

        if (enrollment.attendanceStatus === 'Completed') {
            enrollment.completedAt = new Date();
            // Cross-module sync: update Employee skill record when targeted skill completed
            if (program.skillTargeted) {
                await Employee.findByIdAndUpdate(enrollment.employeeId, {
                    $addToSet: {
                        skills: {
                            name: program.skillTargeted,
                            level: 'Intermediate',
                            verifiedAt: new Date(),
                            source: `Training: ${program.title}`
                        }
                    }
                });
            }
        }

        await program.save();
        res.json(program);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
