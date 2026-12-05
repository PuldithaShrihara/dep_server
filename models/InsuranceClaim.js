const mongoose = require('mongoose');

const insuranceClaimSchema = new mongoose.Schema(
    {
        policyId: { type: mongoose.Schema.Types.ObjectId, ref: 'InsurancePolicy', required: true },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
        claimDate: { type: String, required: true },
        claimAmount: { type: Number, required: true, min: 0 },
        approvedAmount: { type: Number, default: 0, min: 0 },
        description: { type: String, default: '' },
        status: { type: String, enum: ['Submitted', 'UnderReview', 'Approved', 'Settled', 'Rejected'], default: 'Submitted' },
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.InsuranceClaim || mongoose.model('InsuranceClaim', insuranceClaimSchema);
