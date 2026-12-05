const cors = require('cors');
const mongoose = require('mongoose');

/**
 * Security headers, restricted CORS helper, rate limiting, NoSQL/ReDoS sanitization, and error handler.
 */
function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (typeof res.removeHeader === 'function') res.removeHeader('X-Powered-By');
    if (process.env.NODE_ENV === 'production') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
}

function buildCorsOptions() {
    const raw = process.env.ALLOWED_ORIGINS || process.env.CORS_ORIGINS || '';
    const configured = raw
        .split(',')
        .map((s) => s.trim().replace(/\/$/, ''))
        .filter(Boolean);

    const devDefaults = [
        'http://localhost:5173',
        'http://localhost:5174',
        'http://localhost:3000',
        'http://localhost:5000',
        'http://127.0.0.1:5173',
        'http://127.0.0.1:5000'
    ];

    const allowAllInDev = process.env.NODE_ENV !== 'production' && configured.length === 0;
    const allowedSet = new Set([
        ...configured,
        ...(process.env.NODE_ENV !== 'production' ? devDefaults : []),
        ...(process.env.CLIENT_ORIGIN ? [process.env.CLIENT_ORIGIN.trim().replace(/\/$/, '')] : [])
    ]);

    return {
        origin(origin, callback) {
            if (!origin) return callback(null, true);
            const normalized = origin.replace(/\/$/, '');
            if (allowAllInDev || allowedSet.has(normalized) || allowedSet.has('*')) {
                return callback(null, true);
            }
            if (process.env.RENDER_EXTERNAL_URL && normalized === process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '')) {
                return callback(null, true);
            }
            if (configured.length === 0 && /^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(normalized)) {
                return callback(null, true);
            }
            const err = new Error('Not allowed by CORS');
            err.status = 403;
            return callback(err);
        },
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'x-auth-token', 'x-organization-id', 'x-automation-secret']
    };
}

function createCorsMiddleware() {
    return cors(buildCorsOptions());
}

function createRateLimiter({
    windowMs = 15 * 60 * 1000,
    max = 100,
    message = 'Too many requests. Please try again later.',
    keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown',
    skip = () => false
} = {}) {
    const store = new Map();
    const cleanupTimer = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of store.entries()) {
            if (entry.resetAt <= now) store.delete(key);
        }
    }, Math.min(windowMs, 5 * 60 * 1000));
    if (cleanupTimer.unref) cleanupTimer.unref();

    const middleware = (req, res, next) => {
        if (skip(req)) return next();
        const key = String(keyGenerator(req));
        const now = Date.now();
        let entry = store.get(key);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            store.set(key, entry);
        }
        entry.count += 1;
        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
        res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));
        if (entry.count > max) {
            const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.setHeader('Retry-After', String(retryAfterSec));
            return res.status(429).json({ message, retryAfterSeconds: retryAfterSec });
        }
        next();
    };
    middleware._resetStore = () => store.clear();
    return middleware;
}

function sanitizeObject(val, depth = 0) {
    if (depth > 10 || val === null || val === undefined) return val;
    if (Array.isArray(val)) return val.map((item) => sanitizeObject(item, depth + 1));
    if (typeof val === 'object') {
        const clean = {};
        for (const [k, v] of Object.entries(val)) {
            if (k.startsWith('$') || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            clean[k] = sanitizeObject(v, depth + 1);
        }
        return clean;
    }
    return val;
}

function sanitizeRequestMiddleware(req, res, next) {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
        req.body = sanitizeObject(req.body);
    }
    if (req.query && typeof req.query === 'object') {
        for (const k of Object.keys(req.query)) {
            if (k.startsWith('$') || k === '__proto__' || k === 'constructor' || k === 'prototype') {
                delete req.query[k];
            }
        }
    }
    next();
}

function validateObjectIdParams(...paramNames) {
    return (req, res, next) => {
        for (const name of paramNames) {
            const val = req.params?.[name];
            if (val !== undefined && !mongoose.Types.ObjectId.isValid(val)) {
                return res.status(400).json({ message: `Invalid identifier for ${name}` });
            }
        }
        next();
    };
}

function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickFields(source, allowedFields) {
    const out = {};
    if (!source || typeof source !== 'object') return out;
    for (const key of allowedFields) {
        if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
            out[key] = source[key];
        }
    }
    return out;
}

function isValidDateInput(val) {
    if (val === null || val === undefined || val === '') return true;
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        const [y, m, d] = str.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
    }
    const parsed = new Date(str);
    return !Number.isNaN(parsed.getTime());
}

// eslint-disable-next-line no-unused-vars
function centralizedErrorHandler(err, req, res, next) {
    if (res.headersSent) return next(err);
    const status = err.status || err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
    const isProd = process.env.NODE_ENV === 'production';
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'Uploaded file exceeds the maximum allowed size (5MB).' });
    }
    if (status >= 500) {
        console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err.message);
    }
    const safeMessage = status >= 500 && isProd ? 'An unexpected server error occurred' : (err.message || 'Request failed');
    return res.status(status).json({ message: safeMessage });
}

module.exports = {
    securityHeaders,
    buildCorsOptions,
    createCorsMiddleware,
    createRateLimiter,
    sanitizeObject,
    sanitizeRequestMiddleware,
    validateObjectIdParams,
    escapeRegex,
    pickFields,
    isValidDateInput,
    centralizedErrorHandler
};
