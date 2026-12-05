const mongoose = require('mongoose');

const HR_CATEGORIES = ['People & HR', 'Finance', 'Operations', 'Vehicle', 'Compliance', 'Training', 'Other'];
const HR_FREQUENCIES = ['Monthly', 'Quarterly', 'Annual', 'Ongoing', 'Weekly'];

const hrAreaSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        title: { type: String, required: true, trim: true },
        description: { type: String, default: '', trim: true },
        category: { type: String, required: true, enum: HR_CATEGORIES },
        frequency: { type: String, required: true, enum: HR_FREQUENCIES },
        sortOrder: { type: Number, default: 0 },
        isSystemDefault: { type: Boolean, default: false },
        isArchived: { type: Boolean, default: false, index: true }
    },
    { timestamps: true }
);

hrAreaSchema.index({ title: 1 }, { unique: true });

module.exports = mongoose.models.HrArea || mongoose.model('HrArea', hrAreaSchema);
module.exports.HR_CATEGORIES = HR_CATEGORIES;
module.exports.HR_FREQUENCIES = HR_FREQUENCIES;
