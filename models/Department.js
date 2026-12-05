const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        name: { type: String, required: true, unique: true, trim: true },
        code: { type: String, default: '', trim: true },
        description: { type: String, default: '', trim: true },
        headUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        headEmployeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
        parentDepartmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
        branchName: { type: String, default: '', trim: true },
        objectives: [{ type: String, trim: true }],
        enabledModules: [{ type: String, trim: true }],
        sheetType: {
            type: String,
            enum: ['generic', 'marketing', 'finance', 'rnd', 'admin', 'production'],
            default: 'generic'
        },
        isArchived: { type: Boolean, default: false, index: true }
    },
    { timestamps: true }
);

departmentSchema.index({ organizationId: 1, isArchived: 1 });

module.exports = mongoose.model('Department', departmentSchema);
