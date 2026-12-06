const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema(
    {
        organizationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Organization',
            default: null,
            index: true
        },
        name: { type: String, required: true, trim: true },
        code: { type: String, trim: true, uppercase: true, default: '' },
        description: { type: String, default: '', trim: true },
        sheetType: {
            type: String,
            enum: ['marketing', 'finance', 'rnd', 'admin', 'production', 'generic'],
            default: 'generic'
        },
        headUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        headName: { type: String, default: '', trim: true },
        branchName: { type: String, default: '', trim: true },
        parentDepartmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
        objectives: { type: [String], default: [] },
        enabledModules: { type: [String], default: [] },
        sortOrder: { type: Number, default: 0 },
        isArchived: { type: Boolean, default: false, index: true }
    },
    { timestamps: true }
);

departmentSchema.index({ organizationId: 1, name: 1 }, { unique: true });

module.exports = mongoose.models.Department || mongoose.model('Department', departmentSchema);
