const fs = require('fs');
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const {
    securityHeaders,
    createCorsMiddleware,
    createRateLimiter,
    sanitizeRequestMiddleware
} = require('./middleware/security');
const { errorHandler } = require('./middleware/errorHandler');
const { STORAGE_ROOT, getStorageHealthInfo } = require('./middleware/upload');
const { getEmailProviderStatus } = require('./services/emailService');

function mountOptionalRoute(app, mountPath, modulePath) {
    try {
        const router = require(modulePath);
        app.use(mountPath, router);
    } catch (err) {
        if (err.code !== 'MODULE_NOT_FOUND') {
            console.error(`Failed to mount route ${mountPath} from ${modulePath}:`, err);
            throw err;
        }
    }
}

function createApp() {
    const app = express();
    app.set('trust proxy', 1);

    // Core Security & Parsing Middleware (Phase 1.6)
    app.use(securityHeaders);
    app.use(createCorsMiddleware());
    app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '2mb' }));
    app.use(express.urlencoded({ extended: true, limit: process.env.JSON_BODY_LIMIT || '2mb' }));
    app.use(sanitizeRequestMiddleware);

    // Global API rate limiter (generous for interactive enterprise UI, protects against floods)
    const apiLimiter = createRateLimiter({
        windowMs: 15 * 60 * 1000,
        max: parseInt(process.env.API_RATE_LIMIT || '1500', 10),
        message: 'Too many API requests from this client. Please slow down.'
    });
    app.use('/api', apiLimiter);

    // Only public product images are served statically under /uploads/products.
    // Confidential HR/employee/CV documents live in /uploads/private and MUST go through authenticated /api/files/:id/download.
    const publicProductsDir = path.join(STORAGE_ROOT, 'products');
    app.use('/uploads/products', express.static(publicProductsDir, {
        dotfiles: 'deny',
        index: false,
        maxAge: '1d'
    }));

    // Health & Readiness Endpoints (Phase 1.10)
    app.get('/api/health', (req, res) => {
        res.json({
            status: 'ok',
            timestamp: new Date().toISOString(),
            uptimeSeconds: Math.round(process.uptime())
        });
    });

    app.get('/api/ready', (req, res) => {
        const dbState = mongoose.connection.readyState; // 1 = connected
        const dbLabels = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
        const ready = dbState === 1;
        res.status(ready ? 200 : 503).json({
            status: ready ? 'ready' : 'not_ready',
            database: dbLabels[dbState] || 'unknown',
            storage: getStorageHealthInfo(),
            email: getEmailProviderStatus(),
            timestamp: new Date().toISOString()
        });
    });

    // Core Existing Routes (Phase 1 Hardened)
    app.use('/api/auth', require('./routes/auth'));
    app.use('/api/departments', require('./routes/departments'));
    app.use('/api/plans', require('./routes/plans'));
    app.use('/api/products', require('./routes/productMetrics'));
    app.use('/api/products', require('./routes/products'));
    app.use('/api/users', require('./routes/users'));
    app.use('/api/hr', require('./routes/hr'));
    app.use('/api/resigned-employees', require('./routes/resignedEmployees'));
    app.use('/api/insurance', require('./routes/insurance'));
    app.use('/api/new-employees', require('./routes/newEmployees'));

    // Phase 2 Core Platform Routes (auto-mounted once created)
    mountOptionalRoute(app, '/api/platform', './routes/platform');
    mountOptionalRoute(app, '/api/organization', './routes/organization');
    mountOptionalRoute(app, '/api/roles', './routes/roles');
    mountOptionalRoute(app, '/api/employees', './routes/employees');
    mountOptionalRoute(app, '/api/tasks', './routes/tasks');
    mountOptionalRoute(app, '/api/audit-logs', './routes/auditLogs');
    mountOptionalRoute(app, '/api/files', './routes/files');

    // Phase 3 Automation, Notifications, Documents & Reports Routes
    mountOptionalRoute(app, '/api/automation', './routes/automation');
    mountOptionalRoute(app, '/api/notifications', './routes/notifications');
    mountOptionalRoute(app, '/api/documents', './routes/documents');
    mountOptionalRoute(app, '/api/reports', './routes/reports');

    // Phase 4 Business Modules Routes
    mountOptionalRoute(app, '/api/projects', './routes/projects');
    mountOptionalRoute(app, '/api/marketing', './routes/marketing');
    mountOptionalRoute(app, '/api/rnd', './routes/rnd');

    // Phase 5 Complete HRMS Routes
    mountOptionalRoute(app, '/api/hrms', './routes/hrms');
    mountOptionalRoute(app, '/api/recruitment', './routes/recruitment');
    mountOptionalRoute(app, '/api/onboarding', './routes/onboarding');
    mountOptionalRoute(app, '/api/leave', './routes/leave');
    mountOptionalRoute(app, '/api/attendance', './routes/attendance');
    mountOptionalRoute(app, '/api/insurance-management', './routes/insuranceManagement');
    mountOptionalRoute(app, '/api/probation', './routes/probation');
    mountOptionalRoute(app, '/api/performance', './routes/performance');
    mountOptionalRoute(app, '/api/offboarding', './routes/offboarding');
    mountOptionalRoute(app, '/api/awards', './routes/awards');
    mountOptionalRoute(app, '/api/training', './routes/training');
    mountOptionalRoute(app, '/api/self-service', './routes/selfService');

    // API 404 handler (before SPA fallback)
    app.use('/api', (req, res) => {
        res.status(404).json({ message: 'API route not found' });
    });

    // Serve Vite React build
    const clientDistPath = path.resolve(__dirname, '..', 'client', 'dist');
    const indexHtmlPath = path.join(clientDistPath, 'index.html');

    if (fs.existsSync(clientDistPath)) {
        app.use(express.static(clientDistPath));
    }

    // Express 5 SPA fallback
    app.get('/*splat', (req, res) => {
        if (!fs.existsSync(indexHtmlPath)) {
            return res.status(503).send('Frontend build not found. Run "npm run build" in the client folder.');
        }
        res.sendFile(indexHtmlPath, (err) => {
            if (err && !res.headersSent) {
                res.status(500).send('Unable to serve frontend application.');
            }
        });
    });

    // Centralized Error Handler (must be registered last)
    app.use(errorHandler);

    return app;
}

module.exports = { createApp };
