const express = require('express');
const mongoose = require('mongoose');
const {
    MarketingClient,
    MarketingCampaign,
    MarketingContent,
    CONTENT_WORKFLOW_STAGES
} = require('../models/MarketingModels');
const { authMiddleware, requireNonReadOnly } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');

const router = express.Router();
router.use(authMiddleware);

function assertMarketingAccess(req, res, next) {
    if (req.user.department && req.user.department !== 'Marketing') {
        return res.status(403).json({ message: 'Marketing department authorization required' });
    }
    next();
}

// Marketing Dashboard Analytics
router.get('/dashboard', async (req, res, next) => {
    try {
        const todayIso = new Date().toISOString().slice(0, 10);
        const [clients, campaigns, contents] = await Promise.all([
            MarketingClient.find({ isArchived: { $ne: true } }).lean(),
            MarketingCampaign.find({ isArchived: { $ne: true } }).lean(),
            MarketingContent.find({ isArchived: { $ne: true } }).lean()
        ]);

        const totalBudget = campaigns.reduce((s, c) => s + (c.budget || 0), 0);
        const totalSpend = campaigns.reduce((s, c) => s + (c.actualSpend || 0), 0);
        const totalLeads = campaigns.reduce((s, c) => s + (c.metrics?.leads || 0), 0);
        const totalRevenue = campaigns.reduce((s, c) => s + (c.metrics?.revenueAttributed || 0), 0);

        const upcomingContent = contents
            .filter((c) => c.publishDate && c.publishDate >= todayIso && c.status !== 'Published')
            .sort((a, b) => a.publishDate.localeCompare(b.publishDate))
            .slice(0, 10);

        const overdueContent = contents.filter(
            (c) => c.publishDate && c.publishDate < todayIso && c.status !== 'Published'
        ).length;

        const awaitingApproval = contents.filter((c) =>
            ['Internal Review', 'Client Review'].includes(c.status)
        ).length;

        res.json({
            summary: {
                activeClients: clients.filter((c) => c.status === 'Active').length,
                totalClients: clients.length,
                activeCampaigns: campaigns.filter((c) => c.status === 'Active').length,
                totalCampaigns: campaigns.length,
                pendingContent: contents.filter((c) => c.status !== 'Published').length,
                awaitingApproval,
                overdueContent,
                totalBudget,
                totalSpend,
                totalLeads,
                costPerLead: totalLeads > 0 ? Number((totalSpend / totalLeads).toFixed(2)) : 0,
                roas: totalSpend > 0 ? Number((totalRevenue / totalSpend).toFixed(2)) : 0
            },
            upcomingContent,
            workflowStages: CONTENT_WORKFLOW_STAGES
        });
    } catch (err) {
        next(err);
    }
});

// Clients CRUD
router.get('/clients', async (req, res, next) => {
    try {
        const clients = await MarketingClient.find({ isArchived: { $ne: true } }).sort({ companyName: 1 }).lean();
        res.json({ clients });
    } catch (err) {
        next(err);
    }
});

router.post('/clients', requireNonReadOnly, assertMarketingAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.companyName || !String(b.companyName).trim()) {
            return res.status(400).json({ message: 'Company name is required' });
        }
        const client = await MarketingClient.create({
            organizationId: req.user.organizationId || null,
            companyName: String(b.companyName).trim(),
            brandName: String(b.brandName || '').trim(),
            industry: String(b.industry || '').trim(),
            contactPerson: String(b.contactPerson || '').trim(),
            contactEmail: String(b.contactEmail || '').trim(),
            contactPhone: String(b.contactPhone || '').trim(),
            services: Array.isArray(b.services) ? b.services : [],
            servicePackage: String(b.servicePackage || '').trim(),
            contractStartDate: String(b.contractStartDate || ''),
            contractEndDate: String(b.contractEndDate || ''),
            accountManagerName: String(b.accountManagerName || '').trim(),
            status: b.status || 'Active',
            notes: String(b.notes || '')
        });
        await recordAudit({ req, action: 'MARKETING_CLIENT_CREATED', module: 'marketing', resourceType: 'MarketingClient', resourceId: client._id, summary: `Registered marketing client ${client.companyName}` });
        res.status(201).json(client);
    } catch (err) {
        next(err);
    }
});

router.patch('/clients/:id', requireNonReadOnly, assertMarketingAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid client id' });
        const client = await MarketingClient.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true });
        if (!client) return res.status(404).json({ message: 'Client not found' });
        res.json(client);
    } catch (err) {
        next(err);
    }
});

// Campaigns CRUD & Performance Metrics
router.get('/campaigns', async (req, res, next) => {
    try {
        const filter = { isArchived: { $ne: true } };
        if (req.query.clientId && mongoose.isValidObjectId(req.query.clientId)) filter.clientId = req.query.clientId;
        if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
        const campaigns = await MarketingCampaign.find(filter)
            .populate('clientId', 'companyName brandName')
            .populate('productId', 'name')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ campaigns });
    } catch (err) {
        next(err);
    }
});

router.post('/campaigns', requireNonReadOnly, assertMarketingAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.name || !String(b.name).trim()) return res.status(400).json({ message: 'Campaign name is required' });
        const campaign = await MarketingCampaign.create({
            organizationId: req.user.organizationId || null,
            clientId: b.clientId && mongoose.isValidObjectId(b.clientId) ? b.clientId : null,
            productId: b.productId && mongoose.isValidObjectId(b.productId) ? b.productId : null,
            name: String(b.name).trim(),
            objectives: String(b.objectives || ''),
            targetAudience: String(b.targetAudience || ''),
            channels: Array.isArray(b.channels) ? b.channels : [],
            budget: Number(b.budget) || 0,
            actualSpend: Number(b.actualSpend) || 0,
            startDate: String(b.startDate || ''),
            endDate: String(b.endDate || ''),
            assignedTeam: Array.isArray(b.assignedTeam) ? b.assignedTeam : [],
            status: b.status || 'Planned',
            outcomes: String(b.outcomes || ''),
            metrics: b.metrics || {}
        });
        res.status(201).json(campaign);
    } catch (err) {
        next(err);
    }
});

router.patch('/campaigns/:id', requireNonReadOnly, assertMarketingAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid campaign id' });
        const campaign = await MarketingCampaign.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true });
        if (!campaign) return res.status(404).json({ message: 'Campaign not found' });
        res.json(campaign);
    } catch (err) {
        next(err);
    }
});

// Content Calendar & Approval Workflow
router.get('/content', async (req, res, next) => {
    try {
        const filter = { isArchived: { $ne: true } };
        if (req.query.campaignId && mongoose.isValidObjectId(req.query.campaignId)) filter.campaignId = req.query.campaignId;
        if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
        const items = await MarketingContent.find(filter)
            .populate('campaignId', 'name')
            .populate('clientId', 'companyName')
            .sort({ publishDate: 1, createdAt: -1 })
            .lean();
        res.json({ items, stages: CONTENT_WORKFLOW_STAGES });
    } catch (err) {
        next(err);
    }
});

router.post('/content', requireNonReadOnly, assertMarketingAccess, async (req, res, next) => {
    try {
        const b = req.body || {};
        if (!b.title || !String(b.title).trim()) return res.status(400).json({ message: 'Content title is required' });
        const status = CONTENT_WORKFLOW_STAGES.includes(b.status) ? b.status : 'Draft';
        const item = await MarketingContent.create({
            organizationId: req.user.organizationId || null,
            clientId: b.clientId && mongoose.isValidObjectId(b.clientId) ? b.clientId : null,
            campaignId: b.campaignId && mongoose.isValidObjectId(b.campaignId) ? b.campaignId : null,
            title: String(b.title).trim(),
            contentType: b.contentType || 'Static Post',
            platform: String(b.platform || 'Instagram').trim(),
            brief: String(b.brief || ''),
            caption: String(b.caption || ''),
            script: String(b.script || ''),
            publishDate: String(b.publishDate || ''),
            designerName: String(b.designerName || ''),
            contentCreatorName: String(b.contentCreatorName || ''),
            status,
            assetUrl: String(b.assetUrl || ''),
            revisionHistory: [{
                version: 1,
                status,
                comment: 'Initial draft created',
                actorName: req.user.fullName || req.user.username
            }]
        });
        res.status(201).json(item);
    } catch (err) {
        next(err);
    }
});

router.patch('/content/:id', requireNonReadOnly, assertMarketingAccess, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid content id' });
        const item = await MarketingContent.findById(req.params.id);
        if (!item) return res.status(404).json({ message: 'Content item not found' });

        const b = req.body || {};
        const prevStatus = item.status;
        const fields = ['title', 'contentType', 'platform', 'brief', 'caption', 'script', 'publishDate', 'designerName', 'contentCreatorName', 'assetUrl'];
        for (const f of fields) {
            if (b[f] !== undefined) item[f] = b[f];
        }
        if (b.status && CONTENT_WORKFLOW_STAGES.includes(b.status)) {
            item.status = b.status;
            if (b.status !== prevStatus || b.reviewComment) {
                item.revisionHistory.push({
                    version: (item.revisionHistory?.length || 0) + 1,
                    status: b.status,
                    comment: String(b.reviewComment || `Status changed from ${prevStatus} to ${b.status}`),
                    actorName: req.user.fullName || req.user.username
                });
            }
        }
        await item.save();
        res.json(item);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
