const mongoose = require('mongoose');

const hrCompletionSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        task: { type: mongoose.Schema.Types.ObjectId, ref: 'HrTask', required: true },
        member: { type: mongoose.Schema.Types.ObjectId, ref: 'HrMember', required: true },
        observedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'HrMember', required: false, default: null },
        remarks: { type: String, default: '' },
        evidenceFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
        evidenceNote: { type: String, default: '', trim: true },
        approvalStatus: {
            type: String,
            enum: ['Pending', 'Approved', 'Revision Required'],
            default: 'Approved'
        },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        approvedAt: { type: Date, default: null },
        completedAt: { type: Date, required: true, default: Date.now },
        month: { type: Number, required: true, min: 1, max: 12 },
        year: { type: Number, required: true, min: 2000, max: 2100 }
    },
    { timestamps: true }
);

hrCompletionSchema.index({ task: 1, month: 1, year: 1 }, { unique: true });
hrCompletionSchema.index({ month: 1, year: 1 });

module.exports = mongoose.models.HrCompletion || mongoose.model('HrCompletion', hrCompletionSchema);
