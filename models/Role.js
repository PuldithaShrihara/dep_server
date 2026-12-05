const mongoose = require('mongoose');

const permissionRuleSchema = new mongoose.Schema({
    module: { type: String, required: true, trim: true },
    actions: [{
        type: String,
        enum: ['view', 'create', 'edit', 'delete', 'approve', 'export', '*']
    }],
    scope: {
        type: String,
        enum: ['global', 'branch', 'department', 'own'],
        default: 'department'
    }
}, { _id: false });

const roleSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        name: { type: String, required: true, trim: true },
        displayName: { type: String, required: true, trim: true },
        description: { type: String, default: '', trim: true },
        baseRole: { type: String, default: 'Custom', trim: true },
        isSystem: { type: Boolean, default: false },
        permissions: [permissionRuleSchema],
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

roleSchema.index({ organizationId: 1, name: 1 }, { unique: true });

module.exports = mongoose.models.Role || mongoose.model('Role', roleSchema);
