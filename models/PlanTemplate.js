const mongoose = require('mongoose');

const planTemplateSchema = new mongoose.Schema(
    {
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
        departmentName: { type: String, required: true, trim: true },
        titlePattern: { type: String, default: '{{department}} Monthly Plan — {{month}} {{year}}' },
        description: { type: String, default: '' },
        target: { type: String, default: '' },
        defaultTasks: { type: [mongoose.Schema.Types.Mixed], default: [] },
        isActive: { type: Boolean, default: true },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.PlanTemplate || mongoose.model('PlanTemplate', planTemplateSchema);
