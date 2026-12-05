const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const FileAsset = require('../models/FileAsset');
const HrTask = require('../models/HrTask');
const HrCompletion = require('../models/HrCompletion');
const {
    JobVacancy,
    Candidate,
    OnboardingRecord,
    LeaveRequest,
    LeaveBalance,
    AttendanceRecord,
    InsurancePolicy,
    InsuranceClaim,
    ProbationReview,
    PerformanceReview,
    OffboardingRecord,
    Award,
    TrainingProgram
} = require('../models/HrmsModels');
const { authMiddleware, requireHrAccess } = require('../middleware/auth');
const { canAccessHrArea } = require('../utils/roles');

const router = express.Router();
router.use(authMiddleware);

// 5.1 Live HR Dashboard (100% real authorized database records, zero fake stats)
router.get('/dashboard', requireHrAccess, async (req, res, next) => {
    try {
        const now = new Date();
        const todayIso = now.toISOString().slice(0, 10);
        const curMonth = now.getMonth() + 1;
        const curYear = now.getFullYear();
        const in30Days = new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10);
        const monthPrefix = `${curYear}-${String(curMonth).padStart(2, '0')}`;
        const curMonthDayPrefix = `-${String(curMonth).padStart(2, '0')}-`;

        const [
            employees,
            todayAttendance,
            pendingLeaves,
            onLeaveToday,
            upcomingProbations,
            expiringPolicies,
            pendingOnboardings,
            pendingOffboardings,
            totalHrTasks,
            completedHrTasks,
            openVacancies,
            activeCandidates
        ] = await Promise.all([
            Employee.find({ isArchived: { $ne: true } }).lean(),
            AttendanceRecord.find({ date: todayIso }).lean(),
            LeaveRequest.countDocuments({ status: 'Pending' }),
            LeaveRequest.countDocuments({ status: 'Approved', startDate: { $lte: todayIso }, endDate: { $gte: todayIso } }),
            ProbationReview.find({ status: { $in: ['Active', 'Review Due', 'Extended'] }, expectedEndDate: { $lte: in30Days } })
                .populate('employeeId', 'fullName employeeCode department departmentName designation')
                .lean(),
            InsurancePolicy.find({ status: { $in: ['Active', 'Expiring Soon'] }, expiryDate: { $lte: in30Days } }).lean(),
            OnboardingRecord.countDocuments({ status: { $in: ['Not Started', 'In Progress', 'Pending HR Approval'] } }),
            OffboardingRecord.countDocuments({ status: { $in: ['Initiated', 'Clearance In Progress'] } }),
            HrTask.countDocuments({ isArchived: { $ne: true } }),
            HrCompletion.countDocuments({ month: curMonth, year: curYear }),
            JobVacancy.countDocuments({ status: 'Open' }),
            Candidate.countDocuments({ isArchived: { $ne: true }, stage: { $nin: ['Rejected', 'Employee Onboarding'] } })
        ]);

        const statusOf = (e) => e.employmentStatus || e.status || 'Active';
        const activeEmps = employees.filter((e) => !['Resigned', 'Terminated', 'Archived'].includes(statusOf(e)));
        const newThisMonth = employees.filter((e) => String(e.joiningDate || '').startsWith(monthPrefix));

        const birthdays = activeEmps
            .filter((e) => String(e.dob || e.dateOfBirth || '').includes(curMonthDayPrefix))
            .map((e) => ({ id: e._id, fullName: e.fullName, department: e.department || e.departmentName, dob: e.dob || e.dateOfBirth }));

        const anniversaries = activeEmps
            .filter((e) => {
                const jd = String(e.joiningDate || '');
                return jd.includes(curMonthDayPrefix) && !jd.startsWith(String(curYear));
            })
            .map((e) => ({
                id: e._id,
                fullName: e.fullName,
                department: e.department || e.departmentName,
                joiningDate: e.joiningDate,
                years: curYear - parseInt(String(e.joiningDate).slice(0, 4), 10)
            }));

        res.json({
            headcount: {
                total: employees.length,
                active: activeEmps.length,
                newEmployeesThisMonth: newThisMonth.length,
                probation: employees.filter((e) => statusOf(e) === 'Probation').length,
                confirmed: employees.filter((e) => statusOf(e) === 'Confirmed').length,
                resigned: employees.filter((e) => ['Resigned', 'Terminated'].includes(statusOf(e))).length,
                onLeaveToday
            },
            attendanceToday: {
                date: todayIso,
                present: todayAttendance.filter((a) => ['Present', 'Late', 'Work From Home'].includes(a.status)).length,
                late: todayAttendance.filter((a) => a.status === 'Late').length,
                absent: todayAttendance.filter((a) => a.status === 'Absent').length,
                totalLogged: todayAttendance.length
            },
            actionQueues: {
                pendingLeaveRequests: pendingLeaves,
                upcomingProbationCompletions: upcomingProbations.length,
                upcomingInsuranceRenewals: expiringPolicies.length,
                pendingOnboardingTasks: pendingOnboardings,
                pendingExitClearance: pendingOffboardings
            },
            hrTaskCompletion: {
                month: curMonth,
                year: curYear,
                completed: completedHrTasks,
                total: totalHrTasks,
                percentage: totalHrTasks > 0 ? Math.min(100, Math.round((completedHrTasks / totalHrTasks) * 100)) : 0
            },
            recruitment: {
                openVacancies,
                activeCandidates
            },
            upcomingProbations: upcomingProbations.slice(0, 10),
            expiringPolicies: expiringPolicies.slice(0, 10),
            birthdays,
            anniversaries
        });
    } catch (err) {
        next(err);
    }
});

// 5.2 Complete 360° Employee Profile (permission-scoped confidential protection)
router.get('/employees/:id/profile', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid employee id' });
        const emp = await Employee.findById(req.params.id)
            .populate('reportingManagerId', 'fullName employeeCode designation')
            .populate('userId', 'username role status lastLoginAt')
            .lean();
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const isHr = canAccessHrArea(req.user);
        const isSelf = req.user.employeeId && String(req.user.employeeId) === String(emp._id);
        if (!isHr && !isSelf) {
            return res.status(403).json({ message: 'Unauthorized to view full employee profile' });
        }

        const [
            documents,
            leaveBalances,
            leaveRequests,
            attendance,
            policies,
            probation,
            performanceReviews,
            trainings,
            awards,
            onboarding,
            offboarding
        ] = await Promise.all([
            FileAsset.find({ employeeId: emp._id, isArchived: { $ne: true } }).sort({ createdAt: -1 }).lean(),
            LeaveBalance.find({ employeeId: emp._id }).populate('leaveTypeId', 'name code').lean(),
            LeaveRequest.find({ employeeId: emp._id }).sort({ startDate: -1 }).limit(30).lean(),
            AttendanceRecord.find({ employeeId: emp._id }).sort({ date: -1 }).limit(31).lean(),
            InsurancePolicy.find({ 'enrolledEmployees.employeeId': emp._id }).lean(),
            ProbationReview.findOne({ employeeId: emp._id }).sort({ createdAt: -1 }).lean(),
            PerformanceReview.find({ employeeId: emp._id }).populate('cycleId', 'name periodStart periodEnd').sort({ createdAt: -1 }).lean(),
            TrainingProgram.find({ 'enrollments.employeeId': emp._id }).sort({ startDate: -1 }).lean(),
            Award.find({ employeeId: emp._id }).sort({ createdAt: -1 }).lean(),
            OnboardingRecord.findOne({ employeeId: emp._id }).lean(),
            OffboardingRecord.findOne({ employeeId: emp._id }).sort({ createdAt: -1 }).lean()
        ]);

        // Protect internal HR-only notes if viewed by employee self-service
        const safeEmployee = { ...emp };
        if (!isHr) {
            delete safeEmployee.remarks;
        }

        res.json({
            employee: safeEmployee,
            documents: isHr ? documents : documents.filter((d) => d.visibility !== 'confidential'),
            leaveBalances,
            leaveRequests,
            attendance,
            insurancePolicies: policies,
            probation,
            performanceReviews: isHr
                ? performanceReviews
                : performanceReviews.map((r) => ({ ...r, hrEvaluation: undefined })),
            trainings,
            awards,
            onboarding,
            offboarding
        });
    } catch (err) {
        next(err);
    }
});

// 5.15 Comprehensive HR Reporting Suite & 5.16 Payroll Integration Readiness Summary
router.get('/reports', requireHrAccess, async (req, res, next) => {
    try {
        const { department, year } = req.query;
        const targetYear = Number(year) || new Date().getFullYear();
        const empFilter = { isArchived: { $ne: true } };
        if (department && department !== 'all') {
            empFilter.$or = [{ department }, { departmentName: department }];
        }

        const [
            employees,
            leaveRequests,
            attendanceRecords,
            candidates,
            onboardings,
            offboardings,
            probations,
            claims,
            trainings,
            awards,
            perfReviews
        ] = await Promise.all([
            Employee.find(empFilter).lean(),
            LeaveRequest.find({ startDate: { $regex: `^${targetYear}` } }).lean(),
            AttendanceRecord.find({ date: { $regex: `^${targetYear}` } }).lean(),
            Candidate.find({ isArchived: { $ne: true } }).lean(),
            OnboardingRecord.find().lean(),
            OffboardingRecord.find().lean(),
            ProbationReview.find().lean(),
            InsuranceClaim.find().lean(),
            TrainingProgram.find().lean(),
            Award.find().lean(),
            PerformanceReview.find().lean()
        ]);

        const byDepartment = {};
        for (const e of employees) {
            const d = e.department || e.departmentName || 'Unassigned';
            if (!byDepartment[d]) byDepartment[d] = { department: d, total: 0, active: 0, probation: 0, confirmed: 0, resigned: 0 };
            byDepartment[d].total += 1;
            const st = e.employmentStatus || e.status || 'Active';
            if (st === 'Probation') byDepartment[d].probation += 1;
            if (st === 'Confirmed') byDepartment[d].confirmed += 1;
            if (['Resigned', 'Terminated'].includes(st)) byDepartment[d].resigned += 1;
            else byDepartment[d].active += 1;
        }

        const resignedCount = employees.filter((e) => ['Resigned', 'Terminated'].includes(e.employmentStatus || e.status)).length;
        const turnoverRate = employees.length > 0 ? Number(((resignedCount / employees.length) * 100).toFixed(1)) : 0;

        // 5.16 Structured payroll-integration readiness contract (read-only summary, NO payroll calculation engine)
        const payrollReadiness = employees
            .filter((e) => !['Resigned', 'Terminated', 'Archived'].includes(e.employmentStatus || e.status))
            .map((e) => {
                const empAtt = attendanceRecords.filter((a) => String(a.employeeId) === String(e._id));
                const empLeaves = leaveRequests.filter((l) => String(l.employeeId) === String(e._id) && l.status === 'Approved');
                return {
                    employeeId: String(e._id),
                    employeeCode: e.employeeCode || e.employeeId,
                    fullName: e.fullName,
                    department: e.department || e.departmentName,
                    epfNumber: e.payrollIntegrationMeta?.epfNumber || '',
                    costCenter: e.payrollIntegrationMeta?.costCenter || '',
                    totalWorkingHours: Number(empAtt.reduce((s, a) => s + (a.workingHours || 0), 0).toFixed(2)),
                    totalOvertimeHours: Number(empAtt.reduce((s, a) => s + (a.overtimeHours || 0), 0).toFixed(2)),
                    approvedLeaveDays: empLeaves.reduce((s, l) => s + (l.days || 0), 0),
                    noPayLeaveDays: empLeaves.filter((l) => /no-?pay/i.test(l.leaveTypeName || '')).reduce((s, l) => s + (l.days || 0), 0)
                };
            });

        res.json({
            year: targetYear,
            headcount: { total: employees.length, resigned: resignedCount, turnoverRate },
            departmentBreakdown: Object.values(byDepartment),
            recruitment: {
                totalCandidates: candidates.length,
                hired: candidates.filter((c) => c.convertedEmployeeId).length,
                byStage: candidates.reduce((acc, c) => { acc[c.stage] = (acc[c.stage] || 0) + 1; return acc; }, {})
            },
            onboarding: {
                total: onboardings.length,
                completed: onboardings.filter((o) => o.status === 'Completed').length
            },
            leave: {
                totalRequests: leaveRequests.length,
                approved: leaveRequests.filter((l) => l.status === 'Approved').length,
                pending: leaveRequests.filter((l) => l.status === 'Pending').length,
                totalApprovedDays: leaveRequests.filter((l) => l.status === 'Approved').reduce((s, l) => s + (l.days || 0), 0)
            },
            attendance: {
                totalLogs: attendanceRecords.length,
                lateInstances: attendanceRecords.filter((a) => a.status === 'Late').length,
                totalOvertimeHours: Number(attendanceRecords.reduce((s, a) => s + (a.overtimeHours || 0), 0).toFixed(2))
            },
            insurance: {
                totalClaims: claims.length,
                totalClaimed: claims.reduce((s, c) => s + (c.claimedAmount || 0), 0),
                totalApproved: claims.reduce((s, c) => s + (c.approvedAmount || 0), 0)
            },
            probation: {
                active: probations.filter((p) => ['Active', 'Review Due', 'Extended'].includes(p.status)).length,
                confirmed: probations.filter((p) => p.status === 'Confirmed').length
            },
            performance: {
                totalReviews: perfReviews.length,
                completed: perfReviews.filter((r) => r.status === 'Completed').length
            },
            training: {
                programs: trainings.length,
                totalCost: trainings.reduce((s, t) => s + (t.cost || 0), 0)
            },
            awards: {
                totalNominations: awards.length,
                approved: awards.filter((a) => a.approvalStatus === 'Approved').length
            },
            offboarding: {
                total: offboardings.length,
                completed: offboardings.filter((o) => o.status === 'Completed').length
            },
            payrollIntegrationContract: {
                note: 'Read-only attendance, leave, and overtime aggregation structured for future Payroll module integration (Payroll calculation engine excluded from Phases 0-5).',
                records: payrollReadiness
            }
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
