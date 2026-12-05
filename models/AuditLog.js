const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
        username: { type: String, default: 'system', trim: true },
        userRole: { type: String, default: '', trim: true },
        action: { type: String, required: true, trim: true, index: true },
        module: { type: String, required: true, trim: true, index: true },
        resourceType: { type: String, default: '', trim: true },
        resourceId: { type: String, default: '', trim: true },
        summary: { type: String, default: '', trim: true },
        previousValues: { type: mongoose.Schema.Types.Mixed, default: null },
        updatedValues: { type: mongoose.Schema.Types.Mixed, default: null },
        result: { type: String, enum: ['success', 'failure', 'denied'], default: 'success', index: true },
        ipAddress: { type: String, default: '' },
        userAgent: { type: String, default: '' }
    },
    { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ organizationId: 1, module: 1, createdAt: -1 });

module.exports = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
