const mongoose = require('mongoose');

const milestoneSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true },
    dueDate: { type: String, default: '' },
    status: { type: String, enum: ['Pending', 'In Progress', 'Completed', 'Delayed'], default: 'Pending' },
    completedAt: { type: Date, default: null },
    ownerName: { type: String, default: '' }
}, { _id: true });

const projectSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        name: { type: String, required: true, trim: true },
        code: { type: String, default: '', trim: true, uppercase: true },
        category: { type: String, default: 'General', trim: true },
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
        departmentName: { type: String, default: '', trim: true, index: true },
        description: { type: String, default: '' },
        objectives: [{ type: String, trim: true }],
        status: {
            type: String,
            enum: ['Planning', 'Active', 'On Hold', 'Completed', 'Cancelled'],
            default: 'Active',
            index: true
        },
        priority: { type: String, enum: ['Low', 'Medium', 'High', 'Urgent'], default: 'Medium' },
        startDate: { type: String, default: '' },
        dueDate: { type: String, default: '' },
        managerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        managerName: { type: String, default: '' },
        memberEmployeeIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
        memberNames: [{ type: String, trim: true }],
        milestones: [milestoneSchema],
        budget: { type: Number, default: 0, min: 0 },
        isArchived: { type: Boolean, default: false, index: true },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

projectSchema.index({ departmentName: 1, status: 1, isArchived: 1 });

module.exports = mongoose.models.Project || mongoose.model('Project', projectSchema);
