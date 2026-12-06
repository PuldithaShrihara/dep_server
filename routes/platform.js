const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Organization = require('../models/Organization');
const Department = require('../models/Department');
const User = require('../models/User');
const BusinessPackage = require('../models/BusinessPackage');
const PackageTemplate = require('../models/PackageTemplate');
const AuditLog = require('../models/AuditLog');
const { authMiddleware, requirePlatformAdmin } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');
const {
    MODULE_CATEGORIES,
    DEFAULT_PACKAGE_TEMPLATES,
    validateAndResolvePackageSelection
} = require('../utils/moduleRegistry');

const router = express.Router();

router.use(authMiddleware, requirePlatformAdmin);

async function ensureTemplatesSeeded() {
    const count = await PackageTemplate.countDocuments();
    if (count === 0) {
        await PackageTemplate.insertMany(
            DEFAULT_PACKAGE_TEMPLATES.map((t) => ({ ...t, isSystem: true }))
        );
    }
}

function generateSecureTempPassword() {
    // Meets password policy: >=12 chars, upper, lower, digit, special
    const raw = crypto.randomBytes(8).toString('hex');
    return `Tmp!${raw.slice(0, 6)}A9`;
}

router.get('/overview', async (req, res, next) => {
    try {
        await ensureTemplatesSeeded();
        const [orgs, packages, templates, recentAudit] = await Promise.all([
            Organization.find({ isArchived: { $ne: true } }).lean(),
            BusinessPackage.find({ status: { $ne: 'Archived' } })
                .populate('organizationId', 'name code status enabledModules')
                .populate('adminUserId', 'username email status lastLoginAt')
                .sort({ createdAt: -1 })
                .lean(),
            PackageTemplate.find({ isArchived: { $ne: true } }).lean(),
            AuditLog.find({ module: 'platform' }).sort({ createdAt: -1 }).limit(15).lean()
        ]);

        const clientOrgs = orgs.filter((o) => !o.isDefault);
        const activeClients = clientOrgs.filter((o) => o.status !== 'Suspended').length;
        const suspendedClients = clientOrgs.filter((o) => o.status === 'Suspended').length;

        const moduleUsage = {};
        for (const p of packages) {
            for (const m of p.selectedModules || []) {
                moduleUsage[m] = (moduleUsage[m] || 0) + 1;
            }
        }

        res.json({
            stats: {
                totalClientOrganizations: clientOrgs.length,
                activeClientOrganizations: activeClients,
                suspendedClientOrganizations: suspendedClients,
                totalBusinessPackages: packages.length,
                activeWorkspaces: packages.filter((p) => p.status === 'Active').length,
                totalTemplates: templates.length
            },
            moduleUsage,
            packages,
            recentAudit,
            dbReady: mongoose.connection.readyState === 1
        });
    } catch (err) {
        next(err);
    }
});

router.get('/catalogue', async (req, res, next) => {
    try {
        await ensureTemplatesSeeded();
        const templates = await PackageTemplate.find({ isArchived: { $ne: true } }).sort({ isSystem: -1, name: 1 }).lean();
        res.json({
            categories: MODULE_CATEGORIES,
            templates
        });
    } catch (err) {
        next(err);
    }
});

router.post('/validate-package', (req, res) => {
    const { selectedModules, selectedFeatures } = req.body || {};
    const result = validateAndResolvePackageSelection(selectedModules, selectedFeatures);
    res.status(result.valid ? 200 : 400).json(result);
});

router.get('/templates', async (req, res, next) => {
    try {
        await ensureTemplatesSeeded();
        const templates = await PackageTemplate.find({ isArchived: { $ne: true } }).sort({ isSystem: -1, name: 1 }).lean();
        res.json({ templates });
    } catch (err) {
        next(err);
    }
});

router.post('/templates', async (req, res, next) => {
    try {
        const { name, description, packageType, selectedModules, selectedFeatures } = req.body || {};
        if (!name) return res.status(400).json({ message: 'Template name is required' });
        const resolved = validateAndResolvePackageSelection(selectedModules, selectedFeatures);
        if (!resolved.valid) return res.status(400).json({ message: resolved.errors.join('; ') });

        const tpl = await PackageTemplate.create({
            name: String(name).trim(),
            description: String(description || '').trim(),
            packageType: String(packageType || 'Custom').trim(),
            selectedModules: resolved.resolvedModules,
            selectedFeatures: resolved.resolvedFeatures,
            isSystem: false
        });
        res.status(201).json(tpl);
    } catch (err) {
        if (err.code === 11000) return res.status(400).json({ message: 'Template name already exists' });
        next(err);
    }
});

router.get('/packages', async (req, res, next) => {
    try {
        const packages = await BusinessPackage.find()
            .populate('organizationId', 'name code status enabledModules timezone branding')
            .populate('adminUserId', 'username email status lastLoginAt')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ packages });
    } catch (err) {
        next(err);
    }
});

/**
 * Atomic/resumable Client Workspace Provisioning:
 * 1. Validates client info, package info, and module dependencies.
 * 2. Prevents duplicate org codes or admin usernames/emails.
 * 3. Creates Organization with enabledModules + branding + branches.
 * 4. Creates initial Department(s) scoped to that Organization.
 * 5. Creates OrgAdmin User with temporary password & mustChangePassword=true.
 * 6. Creates BusinessPackage record + AuditLog (never logs plaintext password).
 */
router.post('/packages/provision', async (req, res, next) => {
    let createdOrg = null;
    let createdAdmin = null;

    try {
        const body = req.body || {};
        const client = body.client || {};
        const pkg = body.package || {};

        const companyName = String(client.companyName || '').trim();
        if (!companyName) {
            return res.status(400).json({ message: 'Client company name is required' });
        }

        const packageName = String(pkg.packageName || '').trim();
        if (!packageName) {
            return res.status(400).json({ message: 'Business package name is required' });
        }

        const resolved = validateAndResolvePackageSelection(pkg.selectedModules, pkg.selectedFeatures);
        if (!resolved.valid) {
            return res.status(400).json({ message: resolved.errors.join('; '), validation: resolved });
        }

        const rawCode = String(client.code || companyName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'CLIENT').toUpperCase();
        const orgCode = `${rawCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

        const adminEmail = client.email ? String(client.email).trim().toLowerCase() : undefined;
        const baseUsername = String(client.adminUsername || `${rawCode.toLowerCase()}_admin`).replace(/[^a-z0-9_.-]/gi, '').toLowerCase();
        const existingUser = await User.findOne({
            $or: [
                { username: baseUsername },
                ...(adminEmail ? [{ email: adminEmail }] : [])
            ]
        }).lean();

        const adminUsername = existingUser ? `${baseUsername}_${crypto.randomBytes(2).toString('hex')}` : baseUsername;
        if (existingUser && adminEmail && existingUser.email === adminEmail) {
            return res.status(400).json({ message: `A user with email ${adminEmail} already exists` });
        }

        // 1. Create Organization
        createdOrg = await Organization.create({
            name: companyName,
            code: orgCode,
            registrationNumber: String(client.registrationNumber || '').trim(),
            email: adminEmail || '',
            phone: String(client.phone || '').trim(),
            address: String(client.address || '').trim(),
            logoUrl: String(client.logoUrl || '').trim(),
            timezone: String(client.timezone || 'Asia/Colombo').trim(),
            branding: {
                primaryColor: client.primaryColor || '#4f46e5',
                accentColor: client.accentColor || '#7c3aed',
                tagline: `${companyName} Workspace`
            },
            branches: [{ name: 'Head Office', code: 'HQ', isHeadOffice: true, isActive: true }],
            enabledModules: resolved.resolvedModules,
            isDefault: false
        });

        // 2. Seed initial organization-scoped Admin/General department
        await Department.create({
            organizationId: createdOrg._id,
            name: 'Admin',
            description: `${companyName} Administration`,
            sheetType: 'admin',
            isArchived: false
        });

        // 3. Provision OrgAdmin account with temporary password & forced password change
        const tempPassword = generateSecureTempPassword();
        const hashedPassword = await bcrypt.hash(tempPassword, 10);
        createdAdmin = await User.create({
            organizationId: createdOrg._id,
            fullName: String(client.contactPerson || `${companyName} Administrator`).trim(),
            username: adminUsername,
            email: adminEmail,
            password: hashedPassword,
            role: 'OrgAdmin',
            department: null,
            status: 'Active',
            isPlatformAdmin: false,
            mustChangePassword: true,
            passwordChangedAt: new Date()
        });

        // 4. Create BusinessPackage record
        const businessPackage = await BusinessPackage.create({
            organizationId: createdOrg._id,
            templateId: pkg.templateId && mongoose.isValidObjectId(pkg.templateId) ? pkg.templateId : null,
            packageName,
            description: String(pkg.description || '').trim(),
            packageType: String(pkg.packageType || 'Custom').trim(),
            implementationNotes: String(pkg.implementationNotes || '').trim(),
            agreedImplementationPrice: Number(pkg.agreedImplementationPrice) || 0,
            maintenancePrice: Number(pkg.maintenancePrice) || 0,
            status: pkg.status === 'Draft' ? 'Draft' : 'Active',
            version: 1,
            selectedModules: resolved.resolvedModules,
            selectedFeatures: resolved.resolvedFeatures,
            includedDependencies: resolved.addedDependencies.map((d) => d.module),
            adminUserId: createdAdmin._id,
            provisionedBy: req.user.id,
            provisioningStatus: 'Provisioned',
            clientInfoSnapshot: {
                companyName,
                industry: String(client.industry || '').trim(),
                contactPerson: String(client.contactPerson || '').trim(),
                contactEmail: adminEmail || '',
                contactPhone: String(client.phone || '').trim(),
                employeeCountEstimate: Number(client.employeeCount) || 0,
                branchCountEstimate: Number(client.branchCount) || 1
            }
        });

        await recordAudit({
            req,
            action: 'CLIENT_WORKSPACE_PROVISIONED',
            module: 'platform',
            resourceType: 'BusinessPackage',
            resourceId: businessPackage._id,
            summary: `Provisioned workspace "${companyName}" (${orgCode}) with package "${packageName}" (${resolved.resolvedModules.length} modules)`
        });

        res.status(201).json({
            package: businessPackage,
            organization: createdOrg,
            validation: resolved,
            credentials: {
                username: adminUsername,
                temporaryPassword: tempPassword,
                mustChangePassword: true,
                note: 'Share these one-time credentials securely. The client administrator will be prompted to change their password upon sign-in.'
            }
        });
    } catch (err) {
        // Rollback partial provisioning on failure
        if (createdAdmin?._id) await User.deleteOne({ _id: createdAdmin._id }).catch(() => {});
        if (createdOrg?._id) {
            await Department.deleteMany({ organizationId: createdOrg._id }).catch(() => {});
            await Organization.deleteOne({ _id: createdOrg._id }).catch(() => {});
        }
        next(err);
    }
});

router.patch('/packages/:id', async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid package id' });
        }
        const pkg = await BusinessPackage.findById(req.params.id);
        if (!pkg) return res.status(404).json({ message: 'Business package not found' });

        const body = req.body || {};
        if (Array.isArray(body.selectedModules)) {
            const resolved = validateAndResolvePackageSelection(body.selectedModules, body.selectedFeatures || pkg.selectedFeatures);
            if (!resolved.valid) return res.status(400).json({ message: resolved.errors.join('; ') });

            pkg.selectedModules = resolved.resolvedModules;
            pkg.selectedFeatures = resolved.resolvedFeatures;
            pkg.includedDependencies = resolved.addedDependencies.map((d) => d.module);
            pkg.version = (pkg.version || 1) + 1;

            // Update Organization enabledModules without deleting any historical data
            await Organization.updateOne(
                { _id: pkg.organizationId },
                { $set: { enabledModules: resolved.resolvedModules } }
            );
        }

        if (body.status && ['Draft', 'Active', 'Suspended', 'Archived'].includes(body.status)) {
            pkg.status = body.status;
            if (body.status === 'Suspended' || body.status === 'Archived') {
                await User.updateMany(
                    { organizationId: pkg.organizationId },
                    { $set: { status: 'Inactive' } }
                );
            } else if (body.status === 'Active') {
                await User.updateMany(
                    { organizationId: pkg.organizationId },
                    { $set: { status: 'Active' } }
                );
            }
        }

        if (body.packageName) pkg.packageName = String(body.packageName).trim();
        if (body.description !== undefined) pkg.description = String(body.description).trim();
        if (body.implementationNotes !== undefined) pkg.implementationNotes = String(body.implementationNotes).trim();

        await pkg.save();

        await recordAudit({
            req,
            action: 'BUSINESS_PACKAGE_UPDATED',
            module: 'platform',
            resourceType: 'BusinessPackage',
            resourceId: pkg._id,
            summary: `Updated package "${pkg.packageName}" (v${pkg.version}, status=${pkg.status})`
        });

        res.json(pkg);
    } catch (err) {
        next(err);
    }
});

router.get('/audit-logs', async (req, res, next) => {
    try {
        const logs = await AuditLog.find({ module: 'platform' }).sort({ createdAt: -1 }).limit(100).lean();
        res.json({ data: logs });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
