const mongoose = require('mongoose');

const marketingCampaignSchema = new mongoose.Schema(
    {
        clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketingClient', default: null, index: true },
        name: { type: String, required: true, trim: true },
        objectives: { type: String, default: '' },
        targetAudience: { type: String, default: '' },
        channels: { type: [String], default: [] },
        budget: { type: Number, default: 0, min: 0 },
        actualSpend: { type: Number, default: 0, min: 0 },
        startDate: { type: String, default: '' },
        endDate: { type: String, default: '' },
        assignedTeam: { type: [String], default: [] },
        status: {
            type: String,
            enum: ['Planned', 'Active', 'Paused', 'Completed', 'Cancelled'],
            default: 'Planned'
        },
        metrics: {
            impressions: { type: Number, default: 0, min: 0 },
            reach: { type: Number, default: 0, min: 0 },
            engagement: { type: Number, default: 0, min: 0 },
            clicks: { type: Number, default: 0, min: 0 },
            leads: { type: Number, default: 0, min: 0 },
            conversions: { type: Number, default: 0, min: 0 },
            revenueAttributed: { type: Number, default: 0, min: 0 }
        },
        outcomes: { type: String, default: '' },
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

module.exports = mongoose.models.MarketingCampaign || mongoose.model('MarketingCampaign', marketingCampaignSchema);
