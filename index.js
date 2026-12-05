require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { DEPARTMENT_NAMES } = require('./constants/departments');
const { seedHrEntities } = require('./utils/seedHrEntities');
const { seedDefaultUsers } = require('./utils/seedDefaultUsers');

function runOptionalSeeder(modulePath, fnName) {
    try {
        const mod = require(modulePath);
        if (typeof mod[fnName] === 'function') return mod[fnName]();
    } catch (err) {
        if (err.code !== 'MODULE_NOT_FOUND') {
            console.warn(`Optional seeder ${fnName} warning:`, err.message);
        }
    }
    return Promise.resolve();
}

// Non-destructive initial seeding of default departments (preserves existing & custom departments)
async function seedDepartments() {
    try {
        const Department = require('./models/Department');
        const sheetTypeMap = {
            Marketing: 'marketing',
            Finance: 'finance',
            'R&D': 'rnd',
            Admin: 'admin',
            Production: 'production'
        };

        for (const name of DEPARTMENT_NAMES) {
            await Department.updateOne(
                { name },
                {
                    $setOnInsert: {
                        name,
                        description: `${name} Department`,
                        sheetType: sheetTypeMap[name] || 'generic',
                        isArchived: false
                    }
                },
                { upsert: true }
            );
        }
    } catch (err) {
        console.error('Error seeding departments:', err.message);
    }
}

mongoose.connection.on('connected', () => console.log('✓ MongoDB connection established'));
mongoose.connection.on('error', (err) => console.error('✗ MongoDB connection error:', err.message));
mongoose.connection.on('disconnected', () => console.log('⚠ MongoDB disconnected'));
mongoose.connection.on('reconnected', () => console.log('✓ MongoDB reconnected'));

async function startServer() {
    try {
        if (!process.env.MONGO_URI) {
            throw new Error('MONGO_URI is not defined in .env file');
        }
        if (!process.env.JWT_SECRET || String(process.env.JWT_SECRET).trim().length < 16) {
            throw new Error(
                'JWT_SECRET must be set in your .env file (recommended 32+ random characters).'
            );
        }

        const buildNonSrvMongoUri = (uri) => {
            if (!uri || typeof uri !== 'string' || !uri.startsWith('mongodb+srv://')) return uri;
            const nonSrv = uri.replace(/^mongodb\+srv:\/\//, 'mongodb://');
            const afterProtocol = nonSrv.replace(/^mongodb:\/\//, '');
            const slashIdx = afterProtocol.indexOf('/');
            const authority = slashIdx === -1 ? afterProtocol : afterProtocol.slice(0, slashIdx);
            const rest = slashIdx === -1 ? '' : afterProtocol.slice(slashIdx);
            const atIdx = authority.lastIndexOf('@');
            if (atIdx !== -1) {
                const creds = authority.slice(0, atIdx);
                const host = authority.slice(atIdx + 1);
                return `mongodb://${creds}@${host.includes(':') ? host : `${host}:27017`}${rest}`;
            }
            return `mongodb://${authority.includes(':') ? authority : `${authority}:27017`}${rest}`;
        };

        const connectOpts = {
            serverSelectionTimeoutMS: 10000,
            socketTimeoutMS: 45000,
            connectTimeoutMS: 10000,
            heartbeatFrequencyMS: 10000
        };

        const primaryUri = process.env.MONGO_URI;
        const nonSrvUri = buildNonSrvMongoUri(primaryUri);
        const localFallbackUri = process.env.MONGO_URI_LOCAL || process.env.MONGO_FALLBACK_URI;

        const candidates = [
            { uri: primaryUri, label: 'MongoDB Primary' },
            ...(nonSrvUri && nonSrvUri !== primaryUri ? [{ uri: nonSrvUri, label: 'MongoDB non-SRV fallback' }] : []),
            ...(localFallbackUri && localFallbackUri !== primaryUri && localFallbackUri !== nonSrvUri
                ? [{ uri: localFallbackUri, label: 'Local Mongo fallback' }]
                : [])
        ];

        let connectedLabel = '';
        let lastErr = null;
        for (const candidate of candidates) {
            try {
                console.log(`Connecting to ${candidate.label}...`);
                await mongoose.disconnect();
                await mongoose.connect(candidate.uri, connectOpts);
                connectedLabel = candidate.label;
                break;
            } catch (err) {
                lastErr = err;
                console.warn(`Connection failed for ${candidate.label}: ${err?.message || err}`);
                await mongoose.disconnect();
            }
        }

        if (!connectedLabel) {
            throw lastErr || new Error('Could not connect to any configured MongoDB URI');
        }

        console.log(`✓ Connected to ${connectedLabel} successfully`);

        // Safe, non-destructive idempotent startup initializers
        await runOptionalSeeder('./utils/seedCorePlatform', 'seedCorePlatform');
        await seedDepartments();
        await seedDefaultUsers();
        await seedHrEntities();
        await runOptionalSeeder('./utils/seedDocumentTemplates', 'seedDocumentTemplates');
        await runOptionalSeeder('./utils/seedAutomationJobs', 'seedAutomationJobs');
        await runOptionalSeeder('./utils/seedHrmsDefaults', 'seedHrmsDefaults');

        // Start in-process automation ticker if enabled (production Render should also use Render Cron Job calling /api/automation/trigger)
        try {
            const { startInProcessScheduler } = require('./services/automationEngine');
            if (process.env.DISABLE_IN_PROCESS_SCHEDULER !== 'true') {
                startInProcessScheduler();
            }
        } catch (err) {
            if (err.code !== 'MODULE_NOT_FOUND') {
                console.warn('Automation scheduler init warning:', err.message);
            }
        }

        const app = createApp();
        const PORT = process.env.PORT || 5000;
        app.listen(PORT, () => {
            console.log(`✓ Server running on port ${PORT}`);
        });
    } catch (err) {
        console.error('✗ Failed to start server:', err.message);
        process.exit(1);
    }
}

if (require.main === module) {
    startServer();
}

module.exports = { startServer, seedDepartments };
