const mongoose = require('mongoose');

const leavePolicySchema = new mongoose.Schema(
    {
        code: { type: String, required: true, unique: true, uppercase: true, trim: true },
        name: { type: String, required: true, trim: true },
        annualEntitlementDays: { type: Number, required: true, min: 0, default: 14 },
        carryForwardMaxDays: { type: Number, min: 0, default: 0 },
        allowHalfDay: { type: Boolean, default: true },
        requiresDocument: { type: Boolean, default: false },
        isPaid: { type: Boolean, default: true },
        isActive: { type: Boolean, default: true }
    },
    { timestamps: true }
);

module.exports = mongoose.models.LeavePolicy || mongoose.model('LeavePolicy', leavePolicySchema);
