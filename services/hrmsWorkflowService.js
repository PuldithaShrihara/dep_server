const Employee = require('../models/Employee');
const Organization = require('../models/Organization');
const User = require('../models/User');
const ResignedEmployeeEntry = require('../models/ResignedEmployeeEntry');
const {
    OnboardingRecord,
    ProbationReview,
    LeaveType,
    LeaveBalance,
    InsurancePolicy,
    OffboardingRecord
} = require('../models/HrmsModels');

function addMonthsIso(isoDate, months) {
    const dt = isoDate ? new Date(isoDate) : new Date();
    if (Number.isNaN(dt.getTime())) return '';
    dt.setMonth(dt.getMonth() + Number(months || 6));
    return dt.toISOString().slice(0, 10);
}

function addDaysIso(isoDate, days) {
    const dt = isoDate ? new Date(isoDate) : new Date();
    if (Number.isNaN(dt.getTime())) return '';
    dt.setDate(dt.getDate() + Number(days || 0));
    return dt.toISOString().slice(0, 10);
}

/**
 * Cross-module workflow (Section 6):
 * Employee Master -> Onboarding -> Probation -> Leave Balances -> Insurance Enrollment Task
 */
async function triggerEmployeeOnboardingWorkflow(employee, { candidateId = null } = {}) {
    const joiningDate = employee.joiningDate || new Date().toISOString().slice(0, 10);
    const probationMonths = employee.probationMonths ?? 6;
    const probationEndDate = employee.probationEndDate || addMonthsIso(joiningDate, probationMonths);

    // 1. Create Onboarding Record (idempotent)
    let onboarding = await OnboardingRecord.findOne({ employeeId: employee._id });
    if (!onboarding) {
        onboarding = await OnboardingRecord.create({
            organizationId: employee.organizationId || null,
            employeeId: employee._id,
            candidateId,
            joiningDate,
            status: 'In Progress',
            tasks: [
                { title: 'Collect NIC, certificates & personal file documents', category: 'HR Documents', assignedOfficer: 'HR Officer', dueDate: addDaysIso(joiningDate, 3) },
                { title: 'Prepare & issue Appointment Letter', category: 'Appointment Letter', assignedOfficer: 'HR Officer', dueDate: joiningDate },
                { title: 'Submit Insurance Enrollment Request', category: 'Insurance Enrollment', assignedOfficer: 'HR Officer', dueDate: addDaysIso(joiningDate, 7), isExternalRequest: true },
                { title: 'Submit IT Account & Email Provisioning Request', category: 'IT Account Request', assignedOfficer: 'IT / Admin', dueDate: joiningDate, isExternalRequest: true },
                { title: 'Submit Company Asset Allocation Request', category: 'Asset Allocation', assignedOfficer: 'Admin', dueDate: addDaysIso(joiningDate, 2), isExternalRequest: true },
                { title: 'Schedule Company Orientation & Policy Briefing', category: 'Orientation', assignedOfficer: 'HR Officer', dueDate: addDaysIso(joiningDate, 5) },
                { title: 'Assign Mandatory Induction Training', category: 'Training', assignedOfficer: 'Training Lead', dueDate: addDaysIso(joiningDate, 14) },
                { title: 'Initialize Probation Tracking & Supervisor Milestones', category: 'Probation Setup', assignedOfficer: 'HR Officer', dueDate: addDaysIso(joiningDate, 7) }
            ],
            requiredDocuments: [
                { name: 'NIC Copy', submitted: false },
                { name: 'Educational Certificates', submitted: false },
                { name: 'Signed Employment Contract', submitted: false },
                { name: 'Profile Photograph', submitted: false }
            ],
            progressPercent: 0
        });
    }

    // 2. Initialize Probation Review if probationMonths > 0 (idempotent)
    let probation = null;
    if (probationMonths > 0) {
        probation = await ProbationReview.findOne({ employeeId: employee._id });
        if (!probation) {
            probation = await ProbationReview.create({
                organizationId: employee.organizationId || null,
                employeeId: employee._id,
                startDate: joiningDate,
                periodMonths: probationMonths,
                expectedEndDate: probationEndDate,
                milestones: [
                    { title: '30-Day Check-In', targetDate: addDaysIso(joiningDate, 30), completed: false },
                    { title: '90-Day Mid-Probation Review', targetDate: addDaysIso(joiningDate, 90), completed: false },
                    { title: 'Final Confirmation Evaluation', targetDate: addDaysIso(probationEndDate, -14), completed: false }
                ],
                status: 'Active'
            });
        }
    }

    // 3. Provision current-year Leave Balances from active LeaveTypes (idempotent)
    const year = new Date().getFullYear();
    const leaveTypes = await LeaveType.find({ isActive: true }).lean();
    for (const lt of leaveTypes) {
        await LeaveBalance.updateOne(
            { employeeId: employee._id, leaveTypeId: lt._id, year },
            {
                $setOnInsert: {
                    organizationId: employee.organizationId || null,
                    employeeId: employee._id,
                    leaveTypeId: lt._id,
                    year,
                    entitled: lt.annualEntitlement,
                    carriedForward: 0,
                    used: 0,
                    pending: 0
                }
            },
            { upsert: true }
        );
    }

    return { onboarding, probation };
}

/**
 * Calculate working days between two YYYY-MM-DD dates honoring Organization workingDays & holidays.
 */
async function calculateWorkingLeaveDays(startDateStr, endDateStr, isHalfDay = false) {
    if (isHalfDay) return 0.5;
    const start = new Date(`${startDateStr}T00:00:00Z`);
    const end = new Date(`${endDateStr}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;

    const org = await Organization.findOne({ isDefault: true }).select('workingDays holidays').lean().catch(() => null);
    const workingDays = Array.isArray(org?.workingDays) && org.workingDays.length
        ? org.workingDays
        : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const holidaySet = new Set((org?.holidays || []).map((h) => h.date));
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    let count = 0;
    const cursor = new Date(start);
    let safety = 0;
    while (cursor <= end && safety < 366) {
        const iso = cursor.toISOString().slice(0, 10);
        const dayName = dayNames[cursor.getUTCDay()];
        if (workingDays.includes(dayName) && !holidaySet.has(iso)) {
            count += 1;
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        safety++;
    }
    return Math.max(count, 0);
}

/**
 * Calculate attendance working hours, late minutes, early departure, and overtime.
 */
function calculateAttendanceMetrics(checkIn, checkOut, shift = { startTime: '08:30', endTime: '17:00', graceMinutes: 15, standardHours: 8 }) {
    const toMins = (hhmm) => {
        if (!hhmm || !/^\d{1,2}:\d{2}$/.test(String(hhmm).trim())) return null;
        const [h, m] = String(hhmm).trim().split(':').map(Number);
        return h * 60 + m;
    };
    const inM = toMins(checkIn);
    const outM = toMins(checkOut);
    const shiftStart = toMins(shift?.startTime || '08:30') ?? 510;
    const shiftEnd = toMins(shift?.endTime || '17:00') ?? 1020;
    const grace = Number(shift?.graceMinutes ?? 15);
    const stdHours = Number(shift?.standardHours ?? 8);

    let lateMinutes = 0;
    let earlyDepartureMinutes = 0;
    let workingHours = 0;
    let overtimeHours = 0;

    if (inM !== null && inM > shiftStart + grace) {
        lateMinutes = inM - shiftStart;
    }
    if (outM !== null && outM < shiftEnd) {
        earlyDepartureMinutes = shiftEnd - outM;
    }
    if (inM !== null && outM !== null && outM > inM) {
        workingHours = Number(((outM - inM) / 60).toFixed(2));
        if (workingHours > stdHours) {
            overtimeHours = Number((workingHours - stdHours).toFixed(2));
        }
    }

    const status = inM === null ? 'Absent' : (lateMinutes > 0 ? 'Late' : 'Present');
    return { workingHours, overtimeHours, lateMinutes, earlyDepartureMinutes, status };
}

/**
 * Cross-module Offboarding Approval Workflow (Phase 5.10):
 * - Generates department clearance checklist
 * - Marks employee assets as Return Requested
 * - Flags enrolled insurance policies as Pending Removal
 * - Schedules User deactivation on finalWorkingDate (NEVER deactivates immediately!)
 * - Syncs with ResignedEmployeeEntry sheet
 */
async function triggerOffboardingApprovalWorkflow(offboarding, employee) {
    if (!offboarding.clearanceTasks || offboarding.clearanceTasks.length === 0) {
        offboarding.clearanceTasks = [
            { department: employee.department || employee.departmentName || 'Department', title: 'Work Handover & Knowledge Transfer', status: 'Pending' },
            { department: 'IT / Admin', title: 'Company Asset & Access Card Return', status: 'Pending' },
            { department: 'HR', title: 'Exit Interview & Company Documents Return', status: 'Pending' },
            { department: 'HR / Insurance', title: 'Insurance Policy Member Removal', status: 'Pending' },
            { department: 'Finance', title: 'Final Settlement & Dues Clearance', status: 'Pending' }
        ];
    }
    offboarding.status = 'Clearance In Progress';
    offboarding.insuranceRemovalStatus = 'Requested';
    offboarding.accountDeactivationScheduledFor = offboarding.finalWorkingDate;
    await offboarding.save();

    // Update Employee status to Notice Period (preserves historical record!)
    employee.status = 'Notice Period';
    employee.employmentStatus = 'Notice Period';
    employee.resignationDetails = {
        resignationDate: offboarding.resignationDate,
        lastWorkingDate: offboarding.finalWorkingDate,
        reason: offboarding.reason,
        offboardingId: offboarding._id
    };
    if (Array.isArray(employee.allocatedAssets)) {
        for (const a of employee.allocatedAssets) {
            if (a.status === 'Allocated') a.status = 'Return Requested';
        }
    }
    await employee.save();

    // Schedule account deactivation for finalWorkingDate (DO NOT deactivate immediately!)
    if (employee.userId && offboarding.finalWorkingDate) {
        const deactDate = new Date(`${offboarding.finalWorkingDate}T18:00:00Z`);
        if (!Number.isNaN(deactDate.getTime())) {
            await User.findByIdAndUpdate(employee.userId, { $set: { scheduledDeactivationAt: deactDate } });
        }
    }

    // Flag active insurance enrollments as Pending Removal
    await InsurancePolicy.updateMany(
        { 'enrolledEmployees.employeeId': employee._id, 'enrolledEmployees.status': 'Enrolled' },
        { $set: { 'enrolledEmployees.$.status': 'Pending Removal' } }
    );

    // Sync with existing ResignedEmployeeEntry sheet for backward compatibility
    const dt = new Date(offboarding.finalWorkingDate || Date.now());
    const month = dt.getMonth() + 1;
    const year = dt.getFullYear();
    const existingSheet = await ResignedEmployeeEntry.findOne({ employeeId: employee._id, isArchived: { $ne: true } });
    if (!existingSheet) {
        await ResignedEmployeeEntry.create({
            organizationId: employee.organizationId || null,
            employeeId: employee._id,
            offboardingId: offboarding._id,
            month,
            year,
            fullName: employee.fullName,
            department: employee.department || employee.departmentName || '',
            remarks: offboarding.reason || 'Initiated via Offboarding Workflow'
        });
    }

    return offboarding;
}

module.exports = {
    addMonthsIso,
    addDaysIso,
    triggerEmployeeOnboardingWorkflow,
    calculateWorkingLeaveDays,
    calculateAttendanceMetrics,
    triggerOffboardingApprovalWorkflow
};
