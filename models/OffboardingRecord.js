const mongoose = require('mongoose');

const offboardingRecordSchema = new mongoose.Schema(
    {
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
        resignationDate: { type: String, required: true },
        noticePeriodDays: { type: Number, default: 30, min: 0 },
        finalWorkingDate: { type: String, required: true },
        reason: { type: String, default: '' },
        status: {
            type: String,
            enum: ['Submitted', 'Approved', 'In Clearance', 'Completed', 'Withdrawn'],
            default: 'Submitted'
        },
        clearanceChecklist: {
            departmentHandover: { type: String, enum: ['Pending', 'Completed'], default: 'Pending' },
            assetReturn: { type: String, enum: ['Pending', 'Completed'], default: 'Pending' },
            insuranceRemoval: { type: String, enum: ['Pending', 'Completed'], default: 'Pending' },
            exitInterview: { type: String, enum: ['Pending', 'Completed'], default: 'Pending' },
            finalSettlement: { type: String, enum: ['Pending', 'Completed'], default: 'Pending' },
            serviceLetter: { type: String, enum: ['Pending', 'Completed'], default: 'Pending' }
        },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        approvedAt: { type: Date, default: null },
        scheduledAccountDeactivationAt: { type: Date, default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.OffboardingRecord || mongoose.model('OffboardingRecord', offboardingRecordSchema);
