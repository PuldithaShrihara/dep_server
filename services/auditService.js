const AuditLog = require('../models/AuditLog');

const SENSITIVE_KEYS = new Set([
    'password',
    'newPassword',
    'currentPassword',
    'confirmPassword',
    'token',
    'refreshToken',
    'secret',
    'mfaSecret',
    'mfaSecretEncrypted',
    'passwordResetTokenHash',
    'authorization',
    'x-auth-token'
]);

function redactSensitive(obj, depth = 0) {
    if (obj === null || obj === undefined || depth > 6) return obj;
    if (Array.isArray(obj)) return obj.slice(0, 50).map((item) => redactSensitive(item, depth + 1));
    if (typeof obj === 'object') {
        const clean = {};
        for (const [k, v] of Object.entries(obj)) {
            if (SENSITIVE_KEYS.has(k) || /password|secret|token/i.test(k)) {
                clean[k] = '[REDACTED]';
            } else {
                clean[k] = redactSensitive(v, depth + 1);
            }
        }
        return clean;
    }
    return obj;
}

async function recordAudit({
    req = null,
    user = null,
    action,
    module,
    resourceType = '',
    resourceId = '',
    summary = '',
    previousValues = null,
    updatedValues = null,
    result = 'success',
    organizationId = null
}) {
    try {
        const actor = user || req?.user || null;
        await AuditLog.create({
            organizationId: organizationId || actor?.organizationId || null,
            userId: actor?.id || actor?._id || null,
            username: actor?.username || 'anonymous',
            userRole: actor?.role || '',
            action,
            module,
            resourceType,
            resourceId: resourceId ? String(resourceId) : '',
            summary,
            previousValues: redactSensitive(previousValues),
            updatedValues: redactSensitive(updatedValues),
            result,
            ipAddress: req?.ip || req?.socket?.remoteAddress || '',
            userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200)
        });
    } catch (err) {
        // Audit logging should never crash primary business transactions
        if (process.env.NODE_ENV !== 'test') {
            console.warn('Audit log write skipped:', err.message);
        }
    }
}

module.exports = { recordAudit, redactSensitive };
