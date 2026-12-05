const mongoose = require('mongoose');

const marketingClientSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        companyName: { type: String, required: true, trim: true },
        brandName: { type: String, default: '', trim: true },
        industry: { type: String, default: '', trim: true },
        contactPerson: { type: String, default: '', trim: true },
        contactEmail: { type: String, default: '', trim: true },
        contactPhone: { type: String, default: '', trim: true },
        services: [{ type: String, trim: true }],
        servicePackage: { type: String, default: '', trim: true },
        contractStartDate: { type: String, default: '' },
        contractEndDate: { type: String, default: '' },
        accountManagerName: { type: String, default: '', trim: true },
        brandGuidelinesUrl: { type: String, default: '' },
        status: { type: String, enum: ['Active', 'Onboarding', 'Paused', 'Completed', 'Archived'], default: 'Active', index: true },
        notes: { type: String, default: '' },
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

const marketingCampaignSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketingClient', default: null, index: true },
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
        planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
        name: { type: String, required: true, trim: true },
        objectives: { type: String, default: '' },
        targetAudience: { type: String, default: '' },
        channels: [{ type: String, trim: true }],
        budget: { type: Number, default: 0, min: 0 },
        actualSpend: { type: Number, default: 0, min: 0 },
        startDate: { type: String, default: '' },
        endDate: { type: String, default: '' },
        assignedTeam: [{ type: String, trim: true }],
        milestones: [{ title: String, dueDate: String, done: { type: Boolean, default: false } }],
        status: { type: String, enum: ['Planned', 'Active', 'Paused', 'Completed', 'Cancelled'], default: 'Planned', index: true },
        outcomes: { type: String, default: '' },
        // Verified manual performance metrics (Phase 4.3)
        metrics: {
            impressions: { type: Number, default: 0, min: 0 },
            reach: { type: Number, default: 0, min: 0 },
            engagement: { type: Number, default: 0, min: 0 },
            clicks: { type: Number, default: 0, min: 0 },
            leads: { type: Number, default: 0, min: 0 },
            conversions: { type: Number, default: 0, min: 0 },
            revenueAttributed: { type: Number, default: 0, min: 0 }
        },
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

const CONTENT_WORKFLOW_STAGES = [
    'Draft',
    'In Progress',
    'Internal Review',
    'Client Review',
    'Revision Required',
    'Approved',
    'Scheduled',
    'Published'
];

const marketingContentSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketingClient', default: null, index: true },
        campaignId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketingCampaign', default: null, index: true },
        title: { type: String, required: true, trim: true },
        contentType: {
            type: String,
            enum: ['Static Post', 'Carousel Post', 'Reel', 'Story', 'Poll', 'Video Script', 'Blog/Article', 'Email', 'Other'],
            default: 'Static Post'
        },
        platform: { type: String, default: 'Instagram', trim: true },
        brief: { type: String, default: '' },
        caption: { type: String, default: '' },
        script: { type: String, default: '' },
        publishDate: { type: String, default: '', index: true },
        designerName: { type: String, default: '' },
        contentCreatorName: { type: String, default: '' },
        status: { type: String, enum: CONTENT_WORKFLOW_STAGES, default: 'Draft', index: true },
        assetFileIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset' }],
        assetUrl: { type: String, default: '' },
        revisionHistory: [{
            version: Number,
            status: String,
            comment: String,
            actorName: String,
            createdAt: { type: Date, default: Date.now }
        }],
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

const MarketingClient = mongoose.models.MarketingClient || mongoose.model('MarketingClient', marketingClientSchema);
const MarketingCampaign = mongoose.models.MarketingCampaign || mongoose.model('MarketingCampaign', marketingCampaignSchema);
const MarketingContent = mongoose.models.MarketingContent || mongoose.model('MarketingContent', marketingContentSchema);

module.exports = {
    MarketingClient,
    MarketingCampaign,
    MarketingContent,
    CONTENT_WORKFLOW_STAGES
};
