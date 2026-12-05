const mongoose = require('mongoose');

const employmentHistorySchema = new mongoose.Schema({
    eventType: {
        type: String,
        enum: ['Joined', 'Probation Extended', 'Confirmed', 'Promoted', 'Transferred', 'Status Changed', 'Resigned', 'Rehired'],
        required: true
    },
    effectiveDate: { type: String, default: '' },
    fromDepartment: { type: String, default: '' },
    toDepartment: { type: String, default: '' },
    fromDesignation: { type: String, default: '' },
    toDesignation: { type: String, default: '' },
    fromBranch: { type: String, default: '' },
    toBranch: { type: String, default: '' },
    remarks: { type: String, default: '' },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    recordedByName: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
}, { _id: true });

const allocatedAssetSchema = new mongoose.Schema({
    assetTag: { type: String, default: '', trim: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, default: 'IT Equipment', trim: true },
    assignedDate: { type: String, default: '' },
    returnedDate: { type: String, default: '' },
    status: { type: String, enum: ['Allocated', 'Return Requested', 'Returned', 'Damaged'], default: 'Allocated' },
    notes: { type: String, default: '' }
}, { _id: true });

const skillSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    level: { type: String, enum: ['Beginner', 'Intermediate', 'Advanced', 'Expert'], default: 'Intermediate' },
    verifiedAt: { type: Date, default: null },
    source: { type: String, default: 'Manual' }
}, { _id: true });

const employeeSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        employeeId: { type: String, trim: true, uppercase: true, sparse: true },
        employeeCode: { type: String, trim: true, uppercase: true, sparse: true, unique: true, default: undefined },
        fullName: { type: String, required: true, trim: true },
        nameWithInitials: { type: String, default: '', trim: true },
        photoUrl: { type: String, default: '', trim: true },
        photoFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
        nic: { type: String, trim: true, uppercase: true, sparse: true, unique: true, default: undefined },
        dob: { type: String, default: '', trim: true },
        dateOfBirth: { type: String, default: '', trim: true }, // YYYY-MM-DD
        dobVerified: { type: Boolean, default: false },
        gender: { type: String, enum: ['', 'Male', 'Female', 'Other'], default: '' },
        email: { type: String, trim: true, lowercase: true, default: '' },
        phone: { type: String, default: '', trim: true },
        address: { type: String, default: '', trim: true },
        emergencyContact: {
            name: { type: String, default: '', trim: true },
            relationship: { type: String, default: '', trim: true },
            phone: { type: String, default: '', trim: true }
        },

        // Organizational placement
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
        department: { type: String, default: '', trim: true, index: true },
        departmentName: { type: String, default: '', trim: true, index: true },
        branchName: { type: String, default: '', trim: true, index: true },
        designation: { type: String, default: '', trim: true },
        reportingManagerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
        employmentType: {
            type: String,
            enum: ['Full-Time', 'Part-Time', 'Contract', 'Intern', 'Consultant'],
            default: 'Full-Time'
        },

        // Employment lifecycle dates & status
        joiningDate: { type: String, default: '', trim: true }, // YYYY-MM-DD
        probationMonths: { type: Number, default: 6, min: 0, max: 36 },
        probationEndDate: { type: String, default: '', trim: true },
        confirmationDate: { type: String, default: '', trim: true },
        employmentStatus: {
            type: String,
            enum: ['Active', 'Probation', 'Confirmed', 'On Leave', 'Notice Period', 'Resigned', 'Terminated', 'Archived'],
            default: 'Probation',
            index: true
        },
        status: {
            type: String,
            enum: ['Active', 'Probation', 'Confirmed', 'On Leave', 'Notice Period', 'Resigned', 'Terminated', 'Archived'],
            default: 'Probation',
            index: true
        },

        // Separate, optional link to system login User account (not every employee needs login)
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },

        // Rich related arrays
        employmentHistory: [employmentHistorySchema],
        allocatedAssets: [allocatedAssetSchema],
        skills: [skillSchema],

        resignationDetails: {
            resignationDate: { type: String, default: '' },
            lastWorkingDate: { type: String, default: '' },
            reason: { type: String, default: '' },
            offboardingId: { type: mongoose.Schema.Types.ObjectId, ref: 'OffboardingRecord', default: null }
        },

        // Future payroll readiness fields (metadata only; no payroll calculation engine in Phases 0-5)
        payrollIntegrationMeta: {
            epfNumber: { type: String, default: '', trim: true },
            costCenter: { type: String, default: '', trim: true },
            payFrequency: { type: String, enum: ['Monthly', 'Bi-Weekly', 'Weekly'], default: 'Monthly' }
        },

        remarks: { type: String, default: '', trim: true },
        isArchived: { type: Boolean, default: false, index: true },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true, optimisticConcurrency: true }
);

employeeSchema.index({ organizationId: 1, departmentName: 1, status: 1 });
employeeSchema.index({ fullName: 'text', employeeId: 'text', nic: 'text', email: 'text', designation: 'text' });

module.exports = mongoose.models.Employee || mongoose.model('Employee', employeeSchema);
