const mongoose = require('mongoose');

// 5.3 Recruitment Management
const jobVacancySchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    title: { type: String, required: true, trim: true },
    departmentName: { type: String, required: true, trim: true },
    branchName: { type: String, default: 'Head Office', trim: true },
    employmentType: { type: String, default: 'Full-Time' },
    positions: { type: Number, default: 1, min: 1 },
    description: { type: String, default: '' },
    requirements: [{ type: String, trim: true }],
    status: { type: String, enum: ['Draft', 'Open', 'On Hold', 'Filled', 'Closed'], default: 'Open', index: true },
    closingDate: { type: String, default: '' },
    hiringManagerName: { type: String, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

const interviewSchema = new mongoose.Schema({
    round: { type: String, default: 'Round 1' },
    scheduledAt: { type: String, default: '' },
    panelMembers: [{ type: String, trim: true }],
    locationOrLink: { type: String, default: '' },
    feedback: { type: String, default: '' },
    score: { type: Number, min: 0, max: 100, default: null },
    recommendation: { type: String, enum: ['Pending', 'Strong Hire', 'Hire', 'Hold', 'Reject'], default: 'Pending' }
}, { _id: true });

const candidateSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    vacancyId: { type: mongoose.Schema.Types.ObjectId, ref: 'JobVacancy', required: true, index: true },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true, lowercase: true },
    phone: { type: String, default: '', trim: true },
    nic: { type: String, default: '', trim: true, uppercase: true },
    source: { type: String, default: 'Direct', trim: true },
    applicationDate: { type: String, default: () => new Date().toISOString().slice(0, 10) },
    cvFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
    cvUrl: { type: String, default: '' },
    stage: { type: String, default: 'Application Received', index: true },
    interviews: [interviewSchema],
    evaluationSummary: { type: String, default: '' },
    overallRating: { type: Number, min: 0, max: 5, default: null },
    offerDetails: {
        designation: { type: String, default: '' },
        proposedJoiningDate: { type: String, default: '' },
        issuedAt: { type: Date, default: null },
        acceptedAt: { type: Date, default: null },
        offerDocumentId: { type: mongoose.Schema.Types.ObjectId, ref: 'GeneratedDocument', default: null }
    },
    rejectionReason: { type: String, default: '' },
    convertedEmployeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    isArchived: { type: Boolean, default: false }
}, { timestamps: true });

// 5.4 Employee Onboarding
const onboardingTaskSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true },
    category: {
        type: String,
        enum: ['HR Documents', 'Appointment Letter', 'Insurance Enrollment', 'IT Account Request', 'Asset Allocation', 'Orientation', 'Training', 'Probation Setup', 'General'],
        default: 'General'
    },
    assignedOfficer: { type: String, default: 'HR Officer' },
    dueDate: { type: String, default: '' },
    status: { type: String, enum: ['Pending', 'In Progress', 'Requested', 'Completed'], default: 'Pending' },
    completedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    isExternalRequest: { type: Boolean, default: false }
}, { _id: true });

const onboardingRecordSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, unique: true },
    candidateId: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', default: null },
    joiningDate: { type: String, default: '' },
    status: { type: String, enum: ['Not Started', 'In Progress', 'Pending HR Approval', 'Completed'], default: 'In Progress', index: true },
    tasks: [onboardingTaskSchema],
    requiredDocuments: [{ name: String, submitted: { type: Boolean, default: false }, fileId: mongoose.Schema.Types.ObjectId }],
    progressPercent: { type: Number, default: 0, min: 0, max: 100 },
    hrApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    hrApprovedAt: { type: Date, default: null },
    approvalHistory: [{ action: String, actorName: String, note: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

// 5.5 Leave Management
const leaveTypeSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    annualEntitlement: { type: Number, default: 14, min: 0 },
    carryForwardAllowed: { type: Boolean, default: false },
    maxCarryForwardDays: { type: Number, default: 0, min: 0 },
    accrualRule: { type: String, enum: ['Annual Upfront', 'Monthly Accrual', 'As Needed'], default: 'Annual Upfront' },
    allowHalfDay: { type: Boolean, default: true },
    isPaid: { type: Boolean, default: true },
    requiresDocument: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true }
}, { timestamps: true });
leaveTypeSchema.index({ organizationId: 1, code: 1 }, { unique: true });

const leaveBalanceSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    leaveTypeId: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    year: { type: Number, required: true },
    entitled: { type: Number, default: 0 },
    carriedForward: { type: Number, default: 0 },
    used: { type: Number, default: 0 },
    pending: { type: Number, default: 0 },
    adjustments: [{ delta: Number, reason: String, actorName: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });
leaveBalanceSchema.index({ employeeId: 1, leaveTypeId: 1, year: 1 }, { unique: true });

const leaveRequestSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    departmentName: { type: String, default: '', index: true },
    leaveTypeId: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    leaveTypeName: { type: String, default: '' },
    startDate: { type: String, required: true, index: true }, // YYYY-MM-DD
    endDate: { type: String, required: true },
    isHalfDay: { type: Boolean, default: false },
    halfDaySession: { type: String, enum: ['', 'Morning', 'Afternoon'], default: '' },
    days: { type: Number, required: true, min: 0.5 },
    reason: { type: String, required: true, trim: true },
    supportingFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
    status: {
        type: String,
        enum: ['Pending', 'Clarification Requested', 'Approved', 'Rejected', 'Cancelled'],
        default: 'Pending',
        index: true
    },
    approverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approverName: { type: String, default: '' },
    approverComment: { type: String, default: '' },
    approvalHistory: [{ action: String, actorName: String, comment: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });

// 5.6 Attendance Management
const shiftSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    name: { type: String, required: true, trim: true },
    startTime: { type: String, required: true, default: '08:30' },
    endTime: { type: String, required: true, default: '17:00' },
    graceMinutes: { type: Number, default: 15, min: 0 },
    standardHours: { type: Number, default: 8, min: 1 },
    isDefault: { type: Boolean, default: false }
}, { timestamps: true });

const attendanceRecordSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    departmentName: { type: String, default: '', index: true },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD
    shiftId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', default: null },
    checkIn: { type: String, default: '' }, // HH:mm
    checkOut: { type: String, default: '' }, // HH:mm
    workingHours: { type: Number, default: 0, min: 0 },
    overtimeHours: { type: Number, default: 0, min: 0 },
    lateMinutes: { type: Number, default: 0, min: 0 },
    earlyDepartureMinutes: { type: Number, default: 0, min: 0 },
    status: {
        type: String,
        enum: ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Holiday', 'Work From Home'],
        default: 'Present',
        index: true
    },
    source: { type: String, enum: ['Self Check-In', 'Manual HR', 'Bulk Import', 'Biometric Adapter'], default: 'Self Check-In' },
    correctionRequest: {
        requested: { type: Boolean, default: false },
        requestedCheckIn: { type: String, default: '' },
        requestedCheckOut: { type: String, default: '' },
        reason: { type: String, default: '' },
        status: { type: String, enum: ['None', 'Pending', 'Approved', 'Rejected'], default: 'None' },
        reviewedBy: { type: String, default: '' }
    },
    remarks: { type: String, default: '' }
}, { timestamps: true });
attendanceRecordSchema.index({ employeeId: 1, date: 1 }, { unique: true });

// 5.7 Insurance Management (extends existing InsuranceEntry with full Policy & Claim models)
const insurancePolicySchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    providerName: { type: String, required: true, trim: true },
    providerContact: { type: String, default: '' },
    policyNumber: { type: String, required: true, unique: true, trim: true },
    policyType: { type: String, enum: ['Life Insurance', 'General Insurance', 'Medical / Health', 'Accident', 'Other'], default: 'Life Insurance' },
    coverageDetails: { type: String, default: '' },
    startDate: { type: String, required: true },
    expiryDate: { type: String, required: true, index: true },
    annualPremium: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['Active', 'Expiring Soon', 'Expired', 'Renewed', 'Cancelled'], default: 'Active' },
    enrolledEmployees: [{
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
        enrolledDate: { type: String, default: '' },
        removedDate: { type: String, default: '' },
        status: { type: String, enum: ['Enrolled', 'Pending Addition', 'Pending Removal', 'Removed'], default: 'Enrolled' },
        monthlyPremium: { type: Number, default: 0 }
    }],
    renewalHistory: [{ renewedDate: String, newExpiryDate: String, premium: Number, notes: String }]
}, { timestamps: true });

const insuranceClaimSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    policyId: { type: mongoose.Schema.Types.ObjectId, ref: 'InsurancePolicy', required: true, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    claimNumber: { type: String, default: '' },
    claimDate: { type: String, default: () => new Date().toISOString().slice(0, 10) },
    incidentDescription: { type: String, required: true },
    claimedAmount: { type: Number, required: true, min: 0 },
    approvedAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['Submitted', 'Under Review', 'Approved', 'Settled', 'Rejected'], default: 'Submitted', index: true },
    documentFileIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset' }],
    remarks: { type: String, default: '' }
}, { timestamps: true });

// 5.8 Probation Management
const probationReviewSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    startDate: { type: String, required: true },
    periodMonths: { type: Number, default: 6, min: 1 },
    expectedEndDate: { type: String, required: true, index: true },
    supervisorName: { type: String, default: '' },
    milestones: [{ title: String, targetDate: String, completed: { type: Boolean, default: false }, notes: String }],
    supervisorFeedback: { type: String, default: '' },
    supervisorRating: { type: Number, min: 1, max: 5, default: null },
    supervisorRecommendation: { type: String, enum: ['Pending', 'Confirm', 'Extend', 'Terminate'], default: 'Pending' },
    hrFeedback: { type: String, default: '' },
    status: { type: String, enum: ['Active', 'Review Due', 'Extended', 'Confirmed', 'Not Confirmed'], default: 'Active', index: true },
    extensionHistory: [{ previousEndDate: String, newEndDate: String, reason: String, decidedBy: String, at: { type: Date, default: Date.now } }],
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    confirmedAt: { type: Date, default: null },
    confirmationDocumentId: { type: mongoose.Schema.Types.ObjectId, ref: 'GeneratedDocument', default: null }
}, { timestamps: true });

// 5.9 Performance Management
const performanceCycleSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    name: { type: String, required: true, trim: true },
    periodStart: { type: String, required: true },
    periodEnd: { type: String, required: true },
    ratingScaleMax: { type: Number, default: 5, min: 3, max: 10 },
    criteria: [{ name: String, weight: Number, description: String }],
    status: { type: String, enum: ['Draft', 'Active', 'Completed', 'Archived'], default: 'Active' }
}, { timestamps: true });

const performanceReviewSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    cycleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PerformanceCycle', required: true, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    departmentName: { type: String, default: '' },
    objectives: [{ title: String, kpiTarget: String, actualAchievement: String, weight: Number }],
    selfEvaluation: { comments: String, rating: Number, submittedAt: Date },
    supervisorEvaluation: { evaluatorName: String, comments: String, rating: Number, criteriaScores: [{ name: String, score: Number }], submittedAt: Date },
    hrEvaluation: { evaluatorName: String, comments: String, finalRating: Number, submittedAt: Date },
    developmentGoals: [{ goal: String, targetDate: String, status: { type: String, default: 'Planned' } }],
    pipRequired: { type: Boolean, default: false },
    pipPlan: { summary: String, startDate: String, reviewDate: String, status: String },
    status: { type: String, enum: ['Draft', 'Self Review', 'Supervisor Review', 'HR Review', 'Completed'], default: 'Self Review', index: true }
}, { timestamps: true });

// 5.10 Employee Offboarding
const offboardingRecordSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    resignationDate: { type: String, required: true },
    noticePeriodDays: { type: Number, default: 30, min: 0 },
    finalWorkingDate: { type: String, required: true, index: true },
    reason: { type: String, default: '' },
    approvalStatus: { type: String, enum: ['Pending Approval', 'Approved', 'Withdrawn'], default: 'Pending Approval', index: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    clearanceTasks: [{
        department: String,
        title: String,
        status: { type: String, enum: ['Pending', 'In Progress', 'Cleared', 'N/A'], default: 'Pending' },
        clearedBy: String,
        clearedAt: Date,
        notes: String
    }],
    assetReturnStatus: { type: String, enum: ['Pending', 'In Progress', 'Completed', 'N/A'], default: 'Pending' },
    insuranceRemovalStatus: { type: String, enum: ['Pending', 'Requested', 'Removed', 'N/A'], default: 'Pending' },
    exitInterview: { completed: { type: Boolean, default: false }, date: String, interviewer: String, feedback: String },
    finalSettlementStatus: { type: String, enum: ['Pending', 'In Progress', 'Approved', 'Settled'], default: 'Pending' },
    accountDeactivationScheduledFor: { type: String, default: '' },
    acceptanceLetterId: { type: mongoose.Schema.Types.ObjectId, ref: 'GeneratedDocument', default: null },
    serviceLetterId: { type: mongoose.Schema.Types.ObjectId, ref: 'GeneratedDocument', default: null },
    progressPercent: { type: Number, default: 0 },
    status: { type: String, enum: ['Initiated', 'Clearance In Progress', 'Completed', 'Cancelled'], default: 'Initiated', index: true }
}, { timestamps: true });

// 5.12 Awards & Incentives
const awardSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    category: {
        type: String,
        enum: ['Attendance Incentive', 'Performance Incentive', 'Best Employee', 'Long Service Award', 'Innovation', 'Spot Recognition', 'Other'],
        required: true
    },
    title: { type: String, required: true, trim: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    period: { type: String, default: '' },
    criteriaNotes: { type: String, default: '' },
    nominatedBy: { type: String, default: '' },
    approvalStatus: { type: String, enum: ['Nominated', 'Under Review', 'Approved', 'Rejected'], default: 'Nominated', index: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    awardedDate: { type: String, default: '' },
    recognitionRemarks: { type: String, default: '' }
}, { timestamps: true });

// 5.13 Training & Development
const trainingProgramSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, default: 'Technical', trim: true },
    provider: { type: String, default: 'Internal', trim: true },
    objectives: { type: String, default: '' },
    startDate: { type: String, default: '' },
    endDate: { type: String, default: '' },
    location: { type: String, default: '' },
    cost: { type: Number, default: 0, min: 0 },
    skillTargeted: { type: String, default: '' },
    status: { type: String, enum: ['Scheduled', 'In Progress', 'Completed', 'Cancelled'], default: 'Scheduled', index: true },
    enrollments: [{
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
        attendanceStatus: { type: String, enum: ['Enrolled', 'Attended', 'Absent', 'Completed'], default: 'Enrolled' },
        evaluationScore: { type: Number, min: 0, max: 100, default: null },
        feedback: { type: String, default: '' },
        certificateIssued: { type: Boolean, default: false },
        completedAt: { type: Date, default: null }
    }]
}, { timestamps: true });

// 5.14 Employee Self-Service (Announcements & HR Requests)
const announcementSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true },
    category: { type: String, enum: ['General', 'HR Policy', 'Event', 'Urgent'], default: 'General' },
    targetDepartment: { type: String, default: 'All' },
    publishedBy: { type: String, default: '' },
    isActive: { type: Boolean, default: true }
}, { timestamps: true });

const hrRequestSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    requestType: {
        type: String,
        enum: ['Profile Update', 'Service Letter', 'Employment Confirmation Letter', 'Insurance Query', 'Asset Request', 'General HR Inquiry'],
        required: true
    },
    subject: { type: String, required: true, trim: true },
    details: { type: String, default: '' },
    requestedChanges: { type: mongoose.Schema.Types.Mixed, default: null },
    status: { type: String, enum: ['Submitted', 'In Progress', 'Approved', 'Completed', 'Rejected'], default: 'Submitted', index: true },
    hrResponse: { type: String, default: '' },
    handledBy: { type: String, default: '' }
}, { timestamps: true });

const getOrCreateModel = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

module.exports = {
    JobVacancy: getOrCreateModel('JobVacancy', jobVacancySchema),
    Candidate: getOrCreateModel('Candidate', candidateSchema),
    OnboardingRecord: getOrCreateModel('OnboardingRecord', onboardingRecordSchema),
    LeaveType: getOrCreateModel('LeaveType', leaveTypeSchema),
    LeaveBalance: getOrCreateModel('LeaveBalance', leaveBalanceSchema),
    LeaveRequest: getOrCreateModel('LeaveRequest', leaveRequestSchema),
    Shift: getOrCreateModel('Shift', shiftSchema),
    AttendanceRecord: getOrCreateModel('AttendanceRecord', attendanceRecordSchema),
    InsurancePolicy: getOrCreateModel('InsurancePolicy', insurancePolicySchema),
    InsuranceClaim: getOrCreateModel('InsuranceClaim', insuranceClaimSchema),
    ProbationReview: getOrCreateModel('ProbationReview', probationReviewSchema),
    PerformanceCycle: getOrCreateModel('PerformanceCycle', performanceCycleSchema),
    PerformanceReview: getOrCreateModel('PerformanceReview', performanceReviewSchema),
    OffboardingRecord: getOrCreateModel('OffboardingRecord', offboardingRecordSchema),
    Award: getOrCreateModel('Award', awardSchema),
    TrainingProgram: getOrCreateModel('TrainingProgram', trainingProgramSchema),
    Announcement: getOrCreateModel('Announcement', announcementSchema),
    HrRequest: getOrCreateModel('HrRequest', hrRequestSchema)
};
