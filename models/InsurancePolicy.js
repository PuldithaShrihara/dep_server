const mongoose = require('mongoose');

const insurancePolicySchema = new mongoose.Schema(
    {
        providerName: { type: String, required: true, trim: true },
        policyNumber: { type: String, required: true, unique: true, trim: true },
        policyType: { type: String, enum: ['Life', 'Health', 'General', 'Accident'], default: 'Health' },
        coverageSummary: { type: String, default: '' },
        startDate: { type: String, default: '' },
        expiryDate: { type: String, default: '', index: true },
        premiumAmount: { type: Number, default: 0, min: 0 },
        status: { type: String, enum: ['Active', 'ExpiringSoon', 'Expired', 'Cancelled'], default: 'Active' },
        enrolledEmployees: [
            {
                employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
                enrolledDate: { type: String, default: '' },
                removedDate: { type: String, default: '' },
                memberStatus: { type: String, enum: ['Active', 'Removed'], default: 'Active' }
            }
        ]
    },
    { timestamps: true }
);

module.exports = mongoose.models.InsurancePolicy || mongoose.model('InsurancePolicy', insurancePolicySchema);
