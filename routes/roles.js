const express = require('express');
const mongoose = require('mongoose');
const Role = require('../models/Role');
const { ALL_MODULE_KEYS: ALL_MODULES } = require('../models/Organization');
const { authMiddleware, requireSystemAdmin } = require('../middleware/auth');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

router.use(authMiddleware);

const DEFAULT_ROLES = [
    {
        name: 'SystemAdmin',
        displayName: 'System Administrator',
        description: 'Full global access across all organizations, modules, users, and settings.',
        isSystem: true,
        permissions: ALL_MODULES.map((m) => ({
            module: m,
            actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
            scope: 'global'
        }))
    },
    {
        name: 'OrgAdmin',
        displayName: 'Organization Administrator',
        description: 'Full access within the organization.',
        isSystem: true,
        permissions: ALL_MODULES.map((m) => ({
            module: m,
            actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
            scope: 'global'
        }))
    },
    {
        name: 'DepartmentHead',
        displayName: 'Department Head',
        description: 'Manages plans, tasks, and approvals for assigned department.',
        isSystem: true,
        permissions: [
            { module: 'department_planning', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'], scope: 'department' },
            { module: 'task_management', actions: ['view', 'create', 'edit', 'delete', 'approve'], scope: 'department' },
            { module: 'reporting', actions: ['view', 'export'], scope: 'department' },
            { module: 'leave_management', actions: ['view', 'approve'], scope: 'department' }
        ]
    },
    {
        name: 'HrOfficer',
        displayName: 'HR Officer',
        description: 'Manages HR operations, employees, recruitment, leave, attendance, insurance, and offboarding.',
        isSystem: true,
        permissions: [
            'hr_operations', 'employee_management', 'recruitment', 'onboarding',
            'leave_management', 'attendance', 'insurance', 'probation',
            'performance', 'offboarding', 'awards', 'training', 'document_management', 'reporting'
        ].map((m) => ({
            module: m,
            actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
            scope: 'global'
        }))
    },
    {
        name: 'Employee',
        displayName: 'Employee',
        description: 'Standard employee self-service and assigned task access.',
        isSystem: true,
        permissions: [
            { module: 'self_service', actions: ['view', 'create'], scope: 'own' },
            { module: 'leave_management', actions: ['view', 'create'], scope: 'own' },
            { module: 'attendance', actions: ['view', 'create'], scope: 'own' },
            { module: 'task_management', actions: ['view', 'edit'], scope: 'own' }
        ]
    },
    {
        name: 'ReadOnly',
        displayName: 'Read-Only User',
        description: 'View-only access without mutation privileges.',
        isSystem: true,
        permissions: [
            { module: 'department_planning', actions: ['view'], scope: 'global' },
            { module: 'reporting', actions: ['view'], scope: 'global' }
        ]
    }
];

router.get('/', async (req, res, next) => {
    try {
        let roles = await Role.find().sort({ isSystem: -1, name: 1 }).lean();
        if (roles.length === 0) {
            await Role.insertMany(DEFAULT_ROLES);
            roles = await Role.find().sort({ isSystem: -1, name: 1 }).lean();
        }
        res.json({ roles, modules: ALL_MODULES });
    } catch (err) {
        next(err);
    }
});

router.post('/', requireSystemAdmin, async (req, res, next) => {
    try {
        const { name, displayName, description, permissions } = req.body || {};
        if (!name || !displayName) {
            return res.status(400).json({ message: 'Role name and display name are required' });
        }
        const role = await Role.create({
            name: String(name).trim(),
            displayName: String(displayName).trim(),
            description: String(description || '').trim(),
            isSystem: false,
            permissions: Array.isArray(permissions) ? permissions : []
        });

        await recordAudit({
            req,
            action: 'ROLE_CREATED',
            module: 'roles',
            resourceType: 'Role',
            resourceId: role._id,
            summary: `Created role "${role.displayName}"`
        });

        res.status(201).json(role);
    } catch (err) {
        if (err.code === 11000) {
            return res.status(400).json({ message: 'Role name already exists' });
        }
        next(err);
    }
});

router.patch('/:id', requireSystemAdmin, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid role id' });
        }
        const role = await Role.findById(req.params.id);
        if (!role) return res.status(404).json({ message: 'Role not found' });

        const { displayName, description, permissions } = req.body || {};
        if (displayName !== undefined) role.displayName = String(displayName).trim();
        if (description !== undefined) role.description = String(description).trim();
        if (Array.isArray(permissions)) role.permissions = permissions;

        await role.save();

        await recordAudit({
            req,
            action: 'ROLE_UPDATED',
            module: 'roles',
            resourceType: 'Role',
            resourceId: role._id,
            summary: `Updated permissions for role "${role.displayName}"`
        });

        res.json(role);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id', requireSystemAdmin, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid role id' });
        }
        const role = await Role.findById(req.params.id);
        if (!role) return res.status(404).json({ message: 'Role not found' });
        if (role.isSystem) {
            return res.status(400).json({ message: 'System roles cannot be deleted' });
        }
        await Role.deleteOne({ _id: role._id });
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
module.exports.DEFAULT_ROLES = DEFAULT_ROLES;
