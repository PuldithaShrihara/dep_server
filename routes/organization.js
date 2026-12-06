const express = require('express');
const Organization = require('../models/Organization');
const { authMiddleware, requireSystemAdmin } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

router.use(authMiddleware);

async function getOrCreateDefaultOrg() {
    let org = await Organization.findOne({ isDefault: true });
    if (!org) {
        org = await Organization.findOne();
    }
    if (!org) {
        org = await Organization.create({
            name: 'Default Organization',
            code: 'ORG-01',
            isDefault: true,
            branches: [{ name: 'Head Office', code: 'HQ', isDefault: true }],
            enabledModules: Organization.ALL_MODULES
        });
    }
    return org;
}

router.get('/', async (req, res, next) => {
    try {
        const org = req.user?.organizationId
            ? await Organization.findById(req.user.organizationId)
            : await getOrCreateDefaultOrg();
        if (!org) {
            return res.status(404).json({ message: 'Organization not found' });
        }
        res.json({
            organization: org,
            availableModules: Organization.ALL_MODULES || Organization.ALL_MODULE_KEYS
        });
    } catch (err) {
        next(err);
    }
});

router.put('/', requireSystemAdmin, async (req, res, next) => {
    try {
        const org = req.user?.organizationId
            ? await Organization.findById(req.user.organizationId)
            : await getOrCreateDefaultOrg();
        if (!org) {
            return res.status(404).json({ message: 'Organization not found' });
        }
        const body = req.body || {};

        const updatable = [
            'name',
            'code',
            'registrationNumber',
            'email',
            'phone',
            'website',
            'address',
            'logoUrl',
            'timezone',
            'financialYearStartMonth'
        ];
        for (const key of updatable) {
            if (body[key] !== undefined) {
                org[key] = body[key];
            }
        }
        if (body.branding && typeof body.branding === 'object') {
            org.branding = {
                primaryColor: body.branding.primaryColor || org.branding?.primaryColor || '#4f46e5',
                accentColor: body.branding.accentColor || org.branding?.accentColor || '#0ea5e9'
            };
        }
        if (body.workingHours && typeof body.workingHours === 'object') {
            org.workingHours = {
                start: body.workingHours.start || org.workingHours?.start || '08:30',
                end: body.workingHours.end || org.workingHours?.end || '17:00'
            };
        }
        if (Array.isArray(body.workingDays)) {
            org.workingDays = body.workingDays;
        }
        if (Array.isArray(body.holidays)) {
            org.holidays = body.holidays;
        }
        if (Array.isArray(body.branches)) {
            org.branches = body.branches;
        }
        if (Array.isArray(body.enabledModules)) {
            const allowedMods = Organization.ALL_MODULES || Organization.ALL_MODULE_KEYS || [];
            org.enabledModules = body.enabledModules.filter((m) =>
                allowedMods.includes(m)
            );
        }

        await org.save();

        await recordAudit({
            req,
            action: 'ORGANIZATION_UPDATED',
            module: 'organization',
            resourceType: 'Organization',
            resourceId: org._id,
            summary: `Updated organization settings for "${org.name}"`
        });

        res.json({
            organization: org,
            availableModules: Organization.ALL_MODULES || Organization.ALL_MODULE_KEYS
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
module.exports.getOrCreateDefaultOrg = getOrCreateDefaultOrg;
