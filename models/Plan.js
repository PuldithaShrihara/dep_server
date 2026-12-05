const mongoose = require('mongoose');

const rdSubtaskSchema = new mongoose.Schema({
    title: { type: String, default: '' },
    responsible: { type: String, default: '' },
    assignedEmployee: { type: String, default: '' },
    status: { type: String, default: 'planning' },
    remark: { type: String, default: '' },
    startDate: { type: String, default: '' },
    endDate: { type: String, default: '' },
    dateCompleted: { type: Date, default: null },
    isDone: { type: Boolean, default: false },
    taskId: { type: mongoose.Schema.Types.ObjectId }
}, { _id: true });

const rdMainTaskSchema = new mongoose.Schema({
    title: { type: String, default: '' },
    responsible: { type: String, default: '' },
    assignedEmployee: { type: String, default: '' },
    status: { type: String, default: 'planning' },
    remark: { type: String, default: '' },
    startDate: { type: String, default: '' },
    endDate: { type: String, default: '' },
    dateCompleted: { type: Date, default: null },
    isDone: { type: Boolean, default: false },
    isManualStatusOverride: { type: Boolean, default: false },
    subtasks: [rdSubtaskSchema]
}, { _id: true });

const kpiSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    targetValue: { type: Number, default: 0 },
    actualValue: { type: Number, default: 0 },
    unit: { type: String, default: '%', trim: true },
    weight: { type: Number, default: 1 }
}, { _id: true });

const revisionSchema = new mongoose.Schema({
    version: { type: Number, default: 1 },
    status: { type: String, default: 'Draft' },
    feedback: { type: String, default: '' },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
}, { _id: true });

const planSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    department: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Department',
        required: true
    },
    planType: {
        type: String,
        enum: ['Monthly', 'Quarterly', 'Annual'],
        default: 'Monthly'
    },
    quarter: { type: Number, min: 1, max: 4, default: null },
    month: {
        type: String,
        required: true
    },
    year: {
        type: Number,
        required: true
    },
    title: {
        type: String,
        required: true,
        unique: false,
        trim: true
    },
    description: { type: String, default: '' },
    objectives: [{ type: String, trim: true }],
    target: { type: String, default: '' },
    status: {
        type: String,
        enum: ['Draft', 'Planned', 'Submitted', 'In Progress', 'Revision Required', 'Approved', 'Completed', 'Cancelled'],
        default: 'Planned'
    },
    approvalStatus: {
        type: String,
        enum: ['Draft', 'Submitted', 'Approved', 'Revision Required'],
        default: 'Draft'
    },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    managerFeedback: { type: String, default: '' },
    revisions: [revisionSchema],
    kpis: [kpiSchema],
    isTemplate: { type: Boolean, default: false, index: true },
    templateName: { type: String, default: '', trim: true },
    isRecurring: { type: Boolean, default: false },
    isArchived: { type: Boolean, default: false, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    tasks: [{
        product: String,
        mediaType: String,
        marketingChannel: String,
        mainGoal: String,
        done: { type: Boolean, default: false },
        description: String,
        outcome: String,
        owner: String,
        assignedEmployees: [String],
        status: String,
        priority: String,
        startDate: String,
        endDate: String,
        assets: String,
        notes: String,
        completedBy: String,
        completedTime: String,
        dateCompleted: Date,
        reportTo: String,
        _isSubtask: { type: Boolean, default: false },
        productImage: String,
        expectedOutcome: String,
        duration: String,
        attachments: String,
        dependencies: [String]
    }],
    rdMainTasks: {
        type: [rdMainTaskSchema],
        default: undefined
    },
    productMetrics: [{
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        monthlyBudget: { type: String, default: '' },
        monthlyTarget: { type: String, default: '' }
    }],
    products: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product'
    }]
}, { timestamps: true });

planSchema.index({ department: 1, year: -1, month: -1 });
planSchema.index({ organizationId: 1, department: 1, isArchived: 1 });

module.exports = mongoose.models.Plan || mongoose.model('Plan', planSchema);
