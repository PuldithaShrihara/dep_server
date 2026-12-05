const mongoose = require('mongoose');

const experimentSchema = new mongoose.Schema({
    code: { type: String, default: '', trim: true },
    title: { type: String, required: true, trim: true },
    hypothesis: { type: String, default: '' },
    conductedBy: { type: String, default: '' },
    conductedDate: { type: String, default: '' },
    sampleBatchNo: { type: String, default: '' },
    testParameters: { type: String, default: '' },
    testResult: { type: String, default: '' },
    qualityScore: { type: Number, min: 0, max: 100, default: null },
    outcome: { type: String, enum: ['Pending', 'Pass', 'Fail', 'Inconclusive'], default: 'Pending' },
    notes: { type: String, default: '' }
}, { _id: true });

const versionSchema = new mongoose.Schema({
    version: { type: String, required: true, trim: true },
    summary: { type: String, default: '' },
    formulaChanges: { type: String, default: '' },
    qualityStatus: { type: String, enum: ['Draft', 'Testing', 'Approved', 'Rejected'], default: 'Draft' },
    approvedBy: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
}, { _id: true });

const rdProjectSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
        projectCode: { type: String, default: '', trim: true, uppercase: true },
        name: { type: String, required: true, trim: true },
        productLine: { type: String, default: '', trim: true },
        objectives: { type: String, default: '' },
        stage: {
            type: String,
            enum: ['Ideation', 'Feasibility', 'Formulation', 'Sample Testing', 'Stability & QA', 'Regulatory Approval', 'Launch Preparation', 'Launched', 'On Hold'],
            default: 'Ideation',
            index: true
        },
        status: {
            type: String,
            enum: ['Planning', 'Active', 'Pending Approval', 'Approved', 'Completed', 'On Hold', 'Cancelled'],
            default: 'Active',
            index: true
        },
        leadName: { type: String, default: '' },
        teamMembers: [{ type: String, trim: true }],
        startDate: { type: String, default: '' },
        targetLaunchDate: { type: String, default: '' },
        budget: { type: Number, default: 0, min: 0 },
        actualCost: { type: Number, default: 0, min: 0 },
        milestones: [{
            title: String,
            dueDate: String,
            status: { type: String, enum: ['Pending', 'In Progress', 'Completed'], default: 'Pending' }
        }],
        experiments: [experimentSchema],
        versions: [versionSchema],
        launchChecklist: [{
            item: String,
            done: { type: Boolean, default: false },
            owner: String
        }],
        approvalStatus: { type: String, enum: ['Draft', 'Submitted', 'Approved', 'Revision Required'], default: 'Draft' },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        approvedAt: { type: Date, default: null },
        qualitySummary: { type: String, default: '' },
        isArchived: { type: Boolean, default: false, index: true },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.RdProject || mongoose.model('RdProject', rdProjectSchema);
