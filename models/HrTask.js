const mongoose = require('mongoose');

const hrTaskSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        area: { type: mongoose.Schema.Types.ObjectId, ref: 'HrArea', required: true, index: true },
        label: { type: String, required: true, trim: true },
        subLabel: { type: String, default: '', trim: true },
        sortOrder: { type: Number, default: 0 },
        frequency: { type: String, enum: ['Monthly', 'Quarterly', 'Annual', 'Ongoing', 'Weekly'], default: 'Monthly' },
        dueDayOfMonth: { type: Number, min: 1, max: 31, default: null },
        defaultAssigneeId: { type: mongoose.Schema.Types.ObjectId, ref: 'HrMember', default: null },
        requiresApproval: { type: Boolean, default: false },
        isCustom: { type: Boolean, default: false },
        isArchived: { type: Boolean, default: false, index: true }
    },
    { timestamps: true }
);

hrTaskSchema.index({ area: 1, label: 1 }, { unique: true });

module.exports = mongoose.models.HrTask || mongoose.model('HrTask', hrTaskSchema);
