const mongoose = require('mongoose');

const hrMemberSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        name: { type: String, required: true, trim: true },
        role: { type: String, required: true, trim: true },
        sortOrder: { type: Number, default: 0 },
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

hrMemberSchema.index({ name: 1 }, { unique: true });

module.exports = mongoose.models.HrMember || mongoose.model('HrMember', hrMemberSchema);
