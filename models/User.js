const mongoose = require('mongoose');

const ROLE_VALUES = [
    'Admin',
    'SystemAdmin',
    'OrgAdmin',
    'DepartmentHead',
    'Manager',
    'DeptHead',
    'Supervisor',
    'HrOfficer',
    'Employee',
    'User',
    'ReadOnly',
    'Custom'
];

const userSchema = new mongoose.Schema(
    {
        organizationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Organization',
            default: null,
            index: true
        },
        fullName: { type: String, default: '', trim: true },
        username: { type: String, required: true, unique: true, trim: true },
        email: {
            type: String,
            trim: true,
            lowercase: true,
            sparse: true,
            unique: true,
            default: undefined
        },
        password: { type: String, required: true },
        role: { type: String, enum: ROLE_VALUES, required: true },
        roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', default: null },
        department: { type: String, trim: true, default: null },
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
        branchName: { type: String, trim: true, default: '' },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
        status: { type: String, enum: ['Active', 'Inactive', 'Locked'], default: 'Active' },

        // Phase 1 Security & Session Management
        tokenVersion: { type: Number, default: 0 },
        failedLoginAttempts: { type: Number, default: 0 },
        lockUntil: { type: Date, default: null },
        passwordChangedAt: { type: Date, default: null },
        lastLoginAt: { type: Date, default: null },
        passwordResetTokenHash: { type: String, default: null, select: false },
        passwordResetExpires: { type: Date, default: null, select: false },

        // MFA Readiness
        mfaEnabled: { type: Boolean, default: false },
        mfaMethod: { type: String, enum: ['none', 'totp', 'email'], default: 'none' },
        mfaSecretEncrypted: { type: String, default: null, select: false },

        // Notification preferences
        notificationPreferences: {
            inApp: { type: Boolean, default: true },
            email: { type: Boolean, default: true },
            taskReminders: { type: Boolean, default: true },
            hrAlerts: { type: Boolean, default: true },
            reports: { type: Boolean, default: true }
        },

        // Scheduled deactivation for offboarding (never auto-deactivate immediately on resignation entry)
        scheduledDeactivationAt: { type: Date, default: null },
        isPlatformAdmin: { type: Boolean, default: false },
        mustChangePassword: { type: Boolean, default: false }
    },
    { timestamps: true }
);

userSchema.index({ role: 1, department: 1, status: 1 });
userSchema.index({ organizationId: 1, status: 1 });

userSchema.methods.isLocked = function () {
    return Boolean(this.lockUntil && this.lockUntil.getTime() > Date.now());
};

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
module.exports.ROLE_VALUES = ROLE_VALUES;
