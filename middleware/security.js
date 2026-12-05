/**
 * Security headers, restricted CORS helper, and centralized safe error handler.
 */

function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    if (process.env.NODE_ENV === 'production') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
}

function buildCorsOptions() {
    const raw = process.env.CORS_ORIGINS || '';
    const configured = raw
        .split(',')
        .map((s) => s.trim())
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
        ...(process.env.CLIENT_ORIGIN ? [process.env.CLIENT_ORIGIN.trim()] : [])
    ]);

    return {
        origin(origin, callback) {
            // Allow same-origin / server-to-server / curl without Origin header
            if (!origin) return callback(null, true);
            if (allowAllInDev || allowedSet.has(origin)) {
                return callback(null, true);
            }
            // Allow Render preview/deployed origin if configured via RENDER_EXTERNAL_URL
            if (process.env.RENDER_EXTERNAL_URL && origin === process.env.RENDER_EXTERNAL_URL) {
                return callback(null, true);
            }
            const err = new Error('Not allowed by CORS');
            err.status = 403;
            return callback(err);
        },
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'x-auth-token']
    };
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

    const safeMessage =
        status >= 500 && isProd
            ? 'An unexpected server error occurred'
            : err.message || 'Request failed';

    return res.status(status).json({ message: safeMessage });
}

const mongoose = require('mongoose');
const { createRateLimiter } = require('./rateLimit');

function validateObjectIdParams(...paramNames) {
    return (req, res, next) => {
        for (const name of paramNames) {
            const val = req.params[name];
            if (val !== undefined && !mongoose.Types.ObjectId.isValid(val)) {
                return res.status(400).json({ message: `Invalid ${name}` });
            }
        }
        next();
    };
}

module.exports = {
    securityHeaders,
    buildCorsOptions,
    centralizedErrorHandler,
    createRateLimiter,
    validateObjectIdParams
};
