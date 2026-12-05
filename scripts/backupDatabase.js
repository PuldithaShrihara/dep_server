/**
 * Safe Logical Database Backup & Restore Utility (Phase 1.10).
 *
 * Usage:
 *   Backup:  node server/scripts/backupDatabase.js --out=./backups/snapshot
 *   Restore: node server/scripts/backupDatabase.js --restore=./backups/snapshot --dry-run
 *            node server/scripts/backupDatabase.js --restore=./backups/snapshot --apply
 *
 * Restore is non-destructive by default (upserts by _id, never drops collections).
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

async function exportDatabase(outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    const collections = await mongoose.connection.db.listCollections().toArray();
    const manifest = { createdAt: new Date().toISOString(), collections: [] };

    for (const col of collections) {
        const docs = await mongoose.connection.db.collection(col.name).find({}).toArray();
        const filePath = path.join(outDir, `${col.name}.json`);
        fs.writeFileSync(filePath, JSON.stringify(docs, null, 2), 'utf8');
        manifest.collections.push({ name: col.name, count: docs.length, file: `${col.name}.json` });
    }

    fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    return manifest;
}

async function restoreDatabase(inDir, { dryRun = true } = {}) {
    const manifestPath = path.join(inDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
        throw new Error(`Backup manifest not found at ${manifestPath}`);
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const report = { dryRun, restored: [] };

    for (const entry of manifest.collections || []) {
        const filePath = path.join(inDir, entry.file);
        if (!fs.existsSync(filePath)) continue;
        const docs = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (!dryRun && docs.length > 0) {
            const col = mongoose.connection.db.collection(entry.name);
            for (const doc of docs) {
                const { _id, ...rest } = doc;
                if (_id) {
                    await col.updateOne({ _id }, { $setOnInsert: rest }, { upsert: true });
                }
            }
        }
        report.restored.push({ collection: entry.name, documents: docs.length });
    }
    return report;
}

if (require.main === module) {
    (async () => {
        const args = process.argv.slice(2);
        const outArg = args.find((a) => a.startsWith('--out='));
        const restoreArg = args.find((a) => a.startsWith('--restore='));
        const apply = args.includes('--apply');

        if (!process.env.MONGO_URI) {
            console.error('MONGO_URI must be set.');
            process.exit(1);
        }
        await mongoose.connect(process.env.MONGO_URI);

        if (restoreArg) {
            const dir = path.resolve(restoreArg.split('=')[1]);
            const result = await restoreDatabase(dir, { dryRun: !apply });
            console.log(JSON.stringify(result, null, 2));
        } else {
            const dir = path.resolve(
                outArg ? outArg.split('=')[1] : path.join(__dirname, '..', 'backups', `backup-${Date.now()}`)
            );
            const manifest = await exportDatabase(dir);
            console.log(`Backup completed at ${dir}`);
            console.log(JSON.stringify(manifest, null, 2));
        }

        await mongoose.disconnect();
    })().catch((err) => {
        console.error('Backup/restore failed:', err.message);
        process.exit(1);
    });
}

module.exports = { exportDatabase, restoreDatabase };
