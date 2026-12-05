const mongoose = require('mongoose');

const AVAILABLE_MODULES = [
    { key: 'department-planning', name: 'Department Planning', dependencies: [] },
    { key: 'task-management', name: 'Task & Project Management', dependencies: [] },
    { key: 'marketing', name: 'Marketing Management', dependencies: ['department-planning'] },
    { key: 'hr-operations', name: 'HR Operations', dependencies: [] },
    { key: 'employee-management', name: 'Employee Management', dependencies: [] },
    { key: 'rnd', name: 'R&D Management', dependencies: ['department-planning'] },
    { key: 'recruitment', name: 'Recruitment', dependencies: ['employee-management'] },
    { key: 'onboarding', name: 'Employee Onboarding', dependencies: ['employee-management'] },
    { key: 'leave', name: 'Leave Management', dependencies: ['employee-management'] },
    { key: 'attendance', name: 'Attendance Management', dependencies: ['employee-management'] },
    { key: 'insurance', name: 'Insurance Management', dependencies: ['employee-management'] },
    { key: 'probation', name: 'Probation Management', dependencies: ['employee-management'] },
    { key: 'performance', name: 'Performance Management', dependencies: ['employee-management'] },
    { key: 'offboarding', name: 'Employee Offboarding', dependencies: ['employee-management'] },
    { key: 'awards', name: 'Awards & Incentives', dependencies: ['employee-management'] },
    { key: 'training', name: 'Training & Development', dependencies: ['employee-management'] },
    { key: 'documents', name: 'Document Management', dependencies: [] },
    { key: 'automation', name: 'Automation Engine', dependencies: [] },
    { key: 'reporting', name: 'Reporting & Analytics', dependencies: [] },
    { key: 'self-service', name: 'Employee Self-Service Portal', dependencies: ['employee-management'] }
];

const ALL_MODULE_KEYS = AVAILABLE_MODULES.map((m) => m.key);

const branchSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    code: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    phone: { type: String, default: '', trim: true },
    timezone: { type: String, default: '' },
    isHeadOffice: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true }
}, { _id: true });

const holidaySchema = new mongoose.Schema({
    date: { type: String, required: true, trim: true }, // YYYY-MM-DD
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ['Public', 'Mercantile', 'Poya', 'Company'], default: 'Public' }
}, { _id: true });

const organizationSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        code: { type: String, required: true, unique: true, trim: true, uppercase: true },
        registrationNumber: { type: String, default: '', trim: true },
        taxId: { type: String, default: '', trim: true },
        email: { type: String, default: '', trim: true },
        phone: { type: String, default: '', trim: true },
        website: { type: String, default: '', trim: true },
        address: { type: String, default: '', trim: true },
        logoUrl: { type: String, default: '', trim: true },
        logoFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
        branding: {
            primaryColor: { type: String, default: '#4f46e5' },
            accentColor: { type: String, default: '#7c3aed' },
            tagline: { type: String, default: 'Enterprise Operations & HRMS Platform' }
        },
        workingHours: {
            start: { type: String, default: '08:30' },
            end: { type: String, default: '17:00' },
            hoursPerDay: { type: Number, default: 8.5 }
        },
        workingDays: {
            type: [String],
            default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
        },
        holidays: [holidaySchema],
        financialYearStartMonth: { type: Number, min: 1, max: 12, default: 4 }, // April default for Sri Lanka
        timezone: { type: String, default: 'Asia/Colombo' },
        branches: [branchSchema],
        enabledModules: {
            type: [String],
            default: ALL_MODULE_KEYS
        },
        settings: {
            probationDefaultMonths: { type: Number, default: 6 },
            noticePeriodDefaultDays: { type: Number, default: 30 },
            allowSelfServiceProfileRequests: { type: Boolean, default: true },
            recruitmentStages: {
                type: [String],
                default: [
                    'Application Received',
                    'Under Review',
                    'Shortlisted',
                    'Interview Scheduled',
                    'Interview Completed',
                    'Selected',
                    'Offer Issued',
                    'Offer Accepted',
                    'Employee Onboarding'
                ]
            }
        },
        isDefault: { type: Boolean, default: false, index: true },
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

module.exports = mongoose.models.Organization || mongoose.model('Organization', organizationSchema);
module.exports.AVAILABLE_MODULES = AVAILABLE_MODULES;
module.exports.ALL_MODULE_KEYS = ALL_MODULE_KEYS;
module.exports.ALL_MODULES = ALL_MODULE_KEYS;
