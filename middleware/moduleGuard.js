const Organization = require('../models/Organization');

/**
 * Middleware factory that blocks access to a module if it is disabled in the active Organization.
 * Falls back to allowing access if no Organization document is configured yet.
 */
function requireModule(moduleKey) {
    return async (req, res, next) => {
        try {
            const filter = req.user?.organizationId
                ? { _id: req.user.organizationId }
                : { isDefault: true };
            const org = await Organization.findOne(filter).select('enabledModules').lean();
            if (!org || !Array.isArray(org.enabledModules)) {
                return next();
            }
            if (!org.enabledModules.includes(moduleKey)) {
                return res.status(403).json({
                    message: `Module "${moduleKey}" is currently disabled for this organization.`,
                    module: moduleKey
                });
            }
            next();
        } catch (err) {
            next(err);
        }
    };
}

module.exports = { requireModule };
