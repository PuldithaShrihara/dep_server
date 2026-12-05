const bcrypt = require('bcryptjs');
const User = require('../models/User');

/**
 * Safe default admin bootstrap:
 * - Never overwrites existing users, passwords, roles, or statuses on restart.
 * - In production, requires SEED_ADMIN_PASSWORD env var if no Admin exists yet.
 * - In non-production, seeds dev bootstrap admin only when no Admin exists or SEED_DEFAULT_USERS=true.
 */
async function seedDefaultUsers() {
    const summary = { created: 0, skippedExisting: 0, errors: [] };

    try {
        const existingAdminCount = await User.countDocuments({
            role: { $in: ['Admin', 'SystemAdmin', 'OrgAdmin'] }
        });

        const forceSeedMissing = process.env.SEED_DEFAULT_USERS === 'true';
        if (existingAdminCount > 0 && !forceSeedMissing) {
            return summary;
        }

        const isProd = process.env.NODE_ENV === 'production';
        const envPassword = process.env.SEED_ADMIN_PASSWORD;
        const envUsername = (process.env.SEED_ADMIN_USERNAME || 'sadmin').trim();

        if (isProd && !envPassword) {
            console.warn(
                '⚠ No Admin user exists and SEED_ADMIN_PASSWORD is not set. ' +
                'Set SEED_ADMIN_PASSWORD in environment to bootstrap the initial admin.'
            );
            return summary;
        }

        const candidates = [
            {
                username: envUsername,
                password: envPassword || 'DevAdmin!2026',
                role: 'Admin',
                department: null,
                fullName: 'Super Administrator'
            }
        ];

        for (const u of candidates) {
            try {
                const existing = await User.findOne({ username: u.username }).select('_id').lean();
                if (existing) {
                    // Never overwrite existing password, role, or status
                    summary.skippedExisting += 1;
                    continue;
                }

                const hashedPassword = await bcrypt.hash(u.password, 10);
                await User.create({
                    username: u.username,
                    password: hashedPassword,
                    role: u.role,
                    department: u.department,
                    fullName: u.fullName || u.username,
                    status: 'Active',
                    passwordChangedAt: new Date()
                });
                summary.created += 1;
            } catch (err) {
                summary.errors.push({ username: u.username, message: err.message });
            }
        }
    } catch (err) {
        summary.errors.push({ username: 'bootstrap', message: err.message });
    }

    return summary;
}

module.exports = { seedDefaultUsers };
