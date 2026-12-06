const Organization = require('../models/Organization');

/**
 * Resolves the trusted organizationId for the authenticated user.
 * - Platform admins (no organizationId) may optionally pass ?organizationId= for inspection,
 *   otherwise default to the default organization.
 * - Organization-scoped users ALWAYS use req.user.organizationId (never trusting client-submitted orgId).
 */
async function resolveUserOrgId(req) {
    if (req.user?.organizationId) {
        return req.user.organizationId;
    }
    const defaultOrg = await Organization.findOne({ isDefault: true }).select('_id').lean();
    return defaultOrg?._id || null;
}

/**
 * Builds a MongoDB filter enforcing organization-level data isolation.
 * Legacy records (organizationId: null) are accessible ONLY to the default organization,
 * never to newly provisioned client organizations.
 */
async function getOrgScopeFilter(req) {
    if (req.user?.organizationId) {
        const defaultOrg = await Organization.findOne({ isDefault: true }).select('_id').lean();
        const isDefault = defaultOrg && String(defaultOrg._id) === String(req.user.organizationId);
        if (isDefault) {
            return { $or: [{ organizationId: req.user.organizationId }, { organizationId: null }] };
        }
        return { organizationId: req.user.organizationId };
    }
    return {};
}

module.exports = { resolveUserOrgId, getOrgScopeFilter };
