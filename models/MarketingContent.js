const mongoose = require('mongoose');

const MARKETING_APPROVAL_STAGES = [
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
        campaignId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketingCampaign', default: null, index: true },
        clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketingClient', default: null },
        title: { type: String, required: true, trim: true },
        contentType: {
            type: String,
            enum: ['Static Post', 'Carousel', 'Reel', 'Story', 'Poll', 'Video Script', 'Article'],
            default: 'Static Post'
        },
        channel: { type: String, default: 'Instagram', trim: true },
        brief: { type: String, default: '' },
        caption: { type: String, default: '' },
        publishDate: { type: String, default: '', index: true },
        assignedDesigner: { type: String, default: '', trim: true },
        assignedCreator: { type: String, default: '', trim: true },
        approvalStatus: {
            type: String,
            enum: MARKETING_APPROVAL_STAGES,
            default: 'Draft',
            index: true
        },
        revisionHistory: [
            {
                fromStatus: String,
                toStatus: String,
                note: String,
                changedBy: String,
                changedAt: { type: Date, default: Date.now }
            }
        ],
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

module.exports = mongoose.models.MarketingContent || mongoose.model('MarketingContent', marketingContentSchema);
module.exports.MARKETING_APPROVAL_STAGES = MARKETING_APPROVAL_STAGES;
