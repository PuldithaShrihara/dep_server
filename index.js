require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const express = require('express');
const mongoose = require('mongoose');
const { createApp } = require('./app');
const cors = require('cors');
const path = require('path');

const authRoutes = require('./routes/auth');
const departmentRoutes = require('./routes/departments');
const planRoutes = require('./routes/plans');
const productRoutes = require('./routes/products');
const userRoutes = require('./routes/users');
const hrRoutes = require('./routes/hr');
const insuranceRoutes = require('./routes/insurance');
const resignedEmployeeRoutes = require('./routes/resignedEmployees');
const newEmployeesRoutes = require('./routes/newEmployees');
const productMetricsRoutes = require('./routes/productMetrics');
const Organization = require('./models/Organization');
const Department = require('./models/Department');
const { DEPARTMENT_NAMES } = require('./constants/departments');
const { seedCorePlatform } = require('./utils/seedCorePlatform');
const { seedDefaultUsers } = require('./utils/seedDefaultUsers');
const { seedHrEntities } = require('./utils/seedHrEntities');
const { seedHrmsDefaults } = require('./utils/seedHrmsDefaults');
const automationEngine = require('./services/automationEngine');

let httpServer = null;
let schedulerStarted = false;
let shuttingDown = false;

function maskMongoUriCredentials(message) {
    return String(message || '').replace(/(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');
}

function validateEnvironment() {
    const isProd = process.env.NODE_ENV === 'production';

    if (!process.env.MONGO_URI || !String(process.env.MONGO_URI).trim()) {
        throw new Error('MONGO_URI is not defined in environment configuration');
    }

    const jwtSecret = String(process.env.JWT_SECRET || '').trim();
    const minSecretLen = isProd ? 32 : 16;
    if (!jwtSecret || jwtSecret.length < minSecretLen) {
        throw new Error(
            `JWT_SECRET must be at least ${minSecretLen} characters${isProd ? ' in production' : ''}.`
        );
    }

    const portRaw = process.env.PORT || '5000';
    const port = Number(portRaw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`Invalid PORT configuration: ${portRaw}`);
    }

    // Diagnostic status for optional integrations (never log actual secrets)
    const emailConfigured = Boolean(
        (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) || process.env.EMAIL_WEBHOOK_URL
    );
    const cronSecretConfigured = Boolean(process.env.AUTOMATION_CRON_SECRET);
    console.log(
        `[env] mode=${process.env.NODE_ENV || 'development'} port=${port} ` +
        `email=${emailConfigured ? 'configured' : 'unconfigured'} ` +
        `cronSecret=${cronSecretConfigured ? 'configured' : 'unconfigured'}`
    );

    return { isProd, port };
}

async function connectDatabase({ isProd }) {
    const connectOpts = {
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        connectTimeoutMS: 10000,
        heartbeatFrequencyMS: 10000
    };

    const candidates = [{ uri: process.env.MONGO_URI.trim(), label: 'MongoDB Primary' }];

    if (process.env.MONGO_URI_DIRECT && String(process.env.MONGO_URI_DIRECT).trim()) {
        candidates.push({ uri: process.env.MONGO_URI_DIRECT.trim(), label: 'MongoDB Direct' });
    }

    // Local fallback is strictly restricted to explicitly authorized non-production environments
    const localFallbackUri = process.env.MONGO_URI_LOCAL || process.env.MONGO_FALLBACK_URI;
    if (!isProd && process.env.ALLOW_LOCAL_MONGO_FALLBACK === 'true' && localFallbackUri) {
        candidates.push({ uri: String(localFallbackUri).trim(), label: 'Local MongoDB Fallback (dev)' });
    }

    let lastErr = null;
    for (const candidate of candidates) {
        try {
            console.log(`Connecting to ${candidate.label}...`);
            if (mongoose.connection.readyState !== 0) {
                await mongoose.disconnect();
            }
            await mongoose.connect(candidate.uri, connectOpts);
            console.log(`✓ Connected to ${candidate.label} successfully`);
            return;
        } catch (err) {
            lastErr = err;
            console.warn(`Connection failed for ${candidate.label}: ${maskMongoUriCredentials(err?.message || err)}`);
            await mongoose.disconnect().catch(() => {});
        }
    }

    throw new Error(maskMongoUriCredentials(lastErr?.message || 'Could not connect to any configured MongoDB URI'));
}

// Non-destructive, organization-scoped department initialization (preserves existing & custom departments)
async function seedDepartments() {
    const defaultOrg = await Organization.findOne({ isDefault: true }).select('_id').lean();
    const orgId = defaultOrg?._id || null;

mongoose.connection.on('error', (err) => {
    console.error('✗ MongoDB connection error:', err);
});

mongoose.connection.on('disconnected', () => {
    console.log('⚠ MongoDB disconnected');
});

mongoose.connection.on('reconnected', () => {
    console.log('✓ MongoDB reconnected');
});

// Database Connection and Server Startup
    const sheetTypeMap = {
        Marketing: 'marketing',
        Finance: 'finance',
        'R&D': 'rnd',
        Admin: 'admin',
        Production: 'production'
    };

    for (const name of DEPARTMENT_NAMES) {
        const filter = orgId ? { organizationId: orgId, name } : { name };
        const existingByName = await Department.findOne({ name }).select('_id organizationId').lean();

        if (existingByName) {
            if (orgId && !existingByName.organizationId) {
                await Department.updateOne(
                    { _id: existingByName._id },
                    { $set: { organizationId: orgId } }
                );
            }
            continue;
        }

        await Department.updateOne(
            filter,
            {
                $setOnInsert: {
                    organizationId: orgId,
                    name,
                    description: `${name} Department`,
                    sheetType: sheetTypeMap[name] || 'generic',
                    isArchived: false
                }
            },
            { upsert: true }
        );
    }
}

async function runStartupSeeders() {
    // Ordered by dependency: Organization/Roles -> Departments -> Users -> HR -> HRMS -> Automation Jobs
    await seedCorePlatform();
    await seedDepartments();
    await seedDefaultUsers();
    await seedHrEntities();
    await seedHrmsDefaults();
    await automationEngine.ensureDefaultJobs();
}

function initializeAutomationScheduler({ isProd }) {
    if (schedulerStarted) return;
    const disabled = process.env.DISABLE_IN_PROCESS_SCHEDULER === 'true';
    if (disabled) {
        console.log('[automation] In-process scheduler disabled via DISABLE_IN_PROCESS_SCHEDULER=true');
        return;
    }

    if (typeof automationEngine.startInProcessScheduler === 'function') {
        automationEngine.startInProcessScheduler();
        schedulerStarted = true;
        console.log('[automation] In-process scheduler initialized');
    } else if (isProd) {
        console.log('[automation] Using external cron trigger (/api/automation/tick)');
    }
}

async function shutdown(signal, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\nReceived ${signal}; shutting down gracefully...`);

    try {
        if (schedulerStarted && typeof automationEngine.stopInProcessScheduler === 'function') {
            automationEngine.stopInProcessScheduler();
            schedulerStarted = false;
        }

        if (httpServer) {
            await new Promise((resolve) => {
                httpServer.close(() => resolve());
                setTimeout(resolve, 5000).unref();
            });
            httpServer = null;
        }

        if (mongoose.connection.readyState !== 0) {
            await mongoose.connection.close(false);
        }
    } catch (err) {
        console.error('Error during shutdown:', err.message);
        exitCode = 1;
    } finally {
        process.exit(exitCode);
    }
}

mongoose.connection.on('connected', () => console.log('✓ MongoDB connection established'));
mongoose.connection.on('error', (err) => console.error('✗ MongoDB connection error:', maskMongoUriCredentials(err.message)));
mongoose.connection.on('disconnected', () => console.log('⚠ MongoDB disconnected'));
mongoose.connection.on('reconnected', () => console.log('✓ MongoDB reconnected'));

async function startServer() {
    try {
        const { isProd, port } = validateEnvironment();
        await connectDatabase({ isProd });
        await runStartupSeeders();
        initializeAutomationScheduler({ isProd });

        const app = createApp();
        httpServer = app.listen(port, () => {
            console.log(`✓ Server running on port ${port}`);
        });

        process.once('SIGTERM', () => shutdown('SIGTERM', 0));
        process.once('SIGINT', () => shutdown('SIGINT', 0));
        process.once('unhandledRejection', (reason) => {
            console.error('Unhandled Promise Rejection:', reason?.message || reason);
            shutdown('unhandledRejection', 1);
        });
        process.once('uncaughtException', (err) => {
            console.error('Uncaught Exception:', err?.message || err);
            shutdown('uncaughtException', 1);
        });

        return httpServer;
    } catch (err) {
        console.error('✗ Failed to start server:', maskMongoUriCredentials(err.message));
        console.error('Error details:', err);
        process.exit(1);
    }
}

// Start the server only when executed directly
if (require.main === module) {
    startServer();
}

module.exports = {
    startServer,
    seedDepartments,
    validateEnvironment,
    maskMongoUriCredentials,
    shutdown
};
