const mongoose = require('mongoose');

const taskCommentSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    username: { type: String, default: '' },
    text: { type: String, required: true, trim: true },
    createdAt: { type: Date, default: Date.now }
}, { _id: true });

const timeLogSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    username: { type: String, default: '' },
    hours: { type: Number, required: true, min: 0.1, max: 24 },
    date: { type: String, required: true },
    note: { type: String, default: '', trim: true },
    createdAt: { type: Date, default: Date.now }
}, { _id: true });

const taskActivitySchema = new mongoose.Schema({
    action: { type: String, required: true },
    actorName: { type: String, default: 'System' },
    details: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now }
}, { _id: true });

const taskSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        module: {
            type: String,
            enum: ['planning', 'projects', 'task_management', 'marketing', 'rnd', 'hr', 'operations'],
            default: 'task_management',
            index: true
        },
        projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null, index: true },
        planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null, index: true },
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
        department: { type: String, default: '', trim: true, index: true },
        departmentName: { type: String, default: '', trim: true },
        parentTaskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', default: null, index: true },

        title: { type: String, required: true, trim: true },
        description: { type: String, default: '', trim: true },
        assignedEmployeeIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
        assignedUserIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
        assigneeNames: [{ type: String, trim: true }],
        assignedEmployeeNames: [{ type: String, trim: true }],
        responsibleManagerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        responsibleManagerName: { type: String, default: '', trim: true },

        priority: {
            type: String,
            enum: ['Low', 'Medium', 'High', 'Urgent'],
            default: 'Medium',
            index: true
        },
        status: {
            type: String,
            enum: ['Todo', 'To Do', 'In Progress', 'In Review', 'Revision Required', 'Approved', 'Completed', 'Blocked', 'Cancelled'],
            default: 'Todo',
            index: true
        },
        startDate: { type: String, default: '' },
        dueDate: { type: String, default: '', index: true },
        completedAt: { type: Date, default: null },
        progress: { type: Number, default: 0, min: 0, max: 100 },
        progressPercent: { type: Number, default: 0, min: 0, max: 100 },
        approvalRequired: { type: Boolean, default: false },
        isRecurring: { type: Boolean, default: false },
        recurrenceRule: { type: mongoose.Schema.Types.Mixed, default: {} },

        estimatedHours: { type: Number, default: 0, min: 0 },
        actualHours: { type: Number, default: 0, min: 0 },
        timeLogs: [timeLogSchema],

        dependencies: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Task' }],
        requiresApproval: { type: Boolean, default: false },
        approvalStatus: {
            type: String,
            enum: ['Not Required', 'Pending', 'Approved', 'Revision Required'],
            default: 'Not Required'
        },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

        recurringConfig: {
            enabled: { type: Boolean, default: false },
            frequency: { type: String, enum: ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Annual'], default: 'Monthly' },
            interval: { type: Number, default: 1, min: 1 },
            nextRunAt: { type: Date, default: null }
        },

        remarks: { type: String, default: '' },
        comments: [taskCommentSchema],
        attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset' }],
        activityHistory: [taskActivitySchema],
        isManualStatusOverride: { type: Boolean, default: false },
        escalatedAt: { type: Date, default: null },
        isArchived: { type: Boolean, default: false, index: true },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

taskSchema.index({ organizationId: 1, status: 1, dueDate: 1 });
taskSchema.index({ projectId: 1, parentTaskId: 1 });

module.exports = mongoose.models.Task || mongoose.model('Task', taskSchema);
