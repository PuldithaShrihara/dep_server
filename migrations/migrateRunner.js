/**
 * Safe Database Migration Runner (Phase 1.8 & Phase 2.3).
 *
 * Usage:
 *   node server/migrations/migrateRunner.js --dry-run
 *   node server/migrations/migrateRunner.js --apply
 *   node server/migrations/migrateRunner.js --rollback
 *
 * Guarantees:
 * - Dry-run mode by default unless --apply is explicitly passed.
 * - Never performs destructive drops or overwrites existing verified records.
 * - Records migration execution metadata in a `migrations` collection.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const migrationSchema = new mongoose.Schema({
    name: { type: String, required: true, unique: true },
    appliedAt: { type: Date, default: Date.now },
    summary: { type: mongoose.Schema.Types.Mixed, default: {} }
});

const MigrationRecord = mongoose.models.MigrationRecord || mongoose.model('MigrationRecord', migrationSchema);

const MIGRATIONS = [
    {
        name: '2026_01_backfill_soft_archive_and_org_defaults',
        description: 'Backfills isArchived: false on legacy Plans, Departments, Products, HrAreas, HrTasks, Employee sheets without altering existing data.',
        async up({ dryRun }) {
            const models = [
                ['Department', require('../models/Department')],
                ['Plan', require('../models/Plan')],
                ['Product', require('../models/Product')],
                ['HrArea', require('../models/HrArea')],
                ['HrTask', require('../models/HrTask')],
                ['NewEmployeeEntry', require('../models/NewEmployeeEntry')],
                ['ResignedEmployeeEntry', require('../models/ResignedEmployeeEntry')],
                ['InsuranceEntry', require('../models/InsuranceEntry')]
            ];
            const summary = {};
            for (const [label, Model] of models) {
                const count = await Model.countDocuments({ isArchived: { $exists: false } });
                summary[label] = { pendingBackfill: count };
                if (!dryRun && count > 0) {
                    const res = await Model.updateMany(
                        { isArchived: { $exists: false } },
                        { $set: { isArchived: false } }
                    );
                    summary[label].updated = res.modifiedCount;
                }
            }
            return summary;
        },
        async down({ dryRun }) {
            return { note: dryRun ? 'Dry-run rollback: no destructive removal needed' : 'Rollback logged; archive flags preserved for safety' };
        }
    },
    {
        name: '2026_02_sync_new_employee_entries_to_master',
        description: 'Safely imports unlinked NewEmployeeEntry rows into the centralized Employee master database with NIC duplicate detection (never overwrites existing employees).',
        async up({ dryRun }) {
            const NewEmployeeEntry = require('../models/NewEmployeeEntry');
            let Employee;
            try {
                Employee = require('../models/Employee');
            } catch {
                return { skipped: 'Employee model not yet available' };
            }
            const unlinked = await NewEmployeeEntry.find({
                employeeId: null,
                isArchived: { $ne: true },
                fullName: { $ne: '' }
            }).lean();

            const summary = { scanned: unlinked.length, wouldCreate: 0, wouldLinkExisting: 0, created: 0, linked: 0 };

            for (const row of unlinked) {
                const nic = String(row.nic || '').trim().toUpperCase();
                let existing = null;
                if (nic) {
                    existing = await Employee.findOne({ nic }).select('_id').lean();
                }
                if (existing) {
                    summary.wouldLinkExisting += 1;
                    if (!dryRun) {
                        await NewEmployeeEntry.updateOne({ _id: row._id }, { $set: { employeeId: existing._id } });
                        summary.linked += 1;
                    }
                } else {
                    summary.wouldCreate += 1;
                    if (!dryRun) {
                        const empCode = `EMP-${Date.now().toString().slice(-5)}-${Math.floor(100 + Math.random() * 900)}`;
                        const created = await Employee.create({
                            employeeId: empCode,
                            fullName: row.fullName,
                            nameWithInitials: row.nameWithInitial || '',
                            nic: nic || undefined,
                            dateOfBirth: row.dob || '',
                            departmentName: row.department || '',
                            phone: row.contactNo || '',
                            status: 'Probation',
                            joiningDate: new Date(row.year, Math.max(0, (row.month || 1) - 1), 1)
                        });
                        await NewEmployeeEntry.updateOne({ _id: row._id }, { $set: { employeeId: created._id } });
                        summary.created += 1;
                    }
                }
            }
            return summary;
        },
        async down({ dryRun }) {
            return { note: dryRun ? 'Dry-run rollback preview' : 'Employee master records retained to prevent data loss' };
        }
    }
];

async function runMigrations({ dryRun = true, rollback = false } = {}) {
    const results = [];
    if (rollback) {
        const latest = await MigrationRecord.findOne().sort({ appliedAt: -1 });
        if (!latest) return [{ message: 'No applied migrations to roll back' }];
        const def = MIGRATIONS.find((m) => m.name === latest.name);
        if (!def) return [{ message: `Migration definition not found for ${latest.name}` }];
        const out = await def.down({ dryRun });
        if (!dryRun) await MigrationRecord.deleteOne({ _id: latest._id });
        results.push({ name: def.name, action: 'rollback', dryRun, out });
        return results;
    }

    for (const m of MIGRATIONS) {
        const alreadyApplied = await MigrationRecord.findOne({ name: m.name }).lean();
        if (alreadyApplied) {
            results.push({ name: m.name, status: 'already_applied', appliedAt: alreadyApplied.appliedAt });
            continue;
        }
        const out = await m.up({ dryRun });
        if (!dryRun) {
            await MigrationRecord.create({ name: m.name, summary: out });
        }
        results.push({ name: m.name, status: dryRun ? 'dry_run_preview' : 'applied', summary: out });
    }
    return results;
}

if (require.main === module) {
    (async () => {
        const args = process.argv.slice(2);
        const apply = args.includes('--apply');
        const rollback = args.includes('--rollback');
        const dryRun = !apply;
        if (!process.env.MONGO_URI) {
            console.error('MONGO_URI is required to run migrations.');
            process.exit(1);
        }
        console.log(`Migration runner mode: ${dryRun ? 'DRY-RUN (no writes)' : 'APPLY'}${rollback ? ' [ROLLBACK]' : ''}`);
        await mongoose.connect(process.env.MONGO_URI);
        const results = await runMigrations({ dryRun, rollback });
        console.log(JSON.stringify(results, null, 2));
        await mongoose.disconnect();
    })().catch((err) => {
        console.error('Migration runner failed:', err);
        process.exit(1);
    });
}

module.exports = { runMigrations, MIGRATIONS };
