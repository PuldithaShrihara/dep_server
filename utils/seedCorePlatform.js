const Organization = require('../models/Organization');
const Role = require('../models/Role');
const { ALL_MODULE_KEYS } = require('../models/Organization');

const DEFAULT_ROLES = [
    {
        name: 'SystemAdmin',
        displayName: 'System Administrator',
        description: 'Full platform configuration, organization, role, module, and user administration.',
        baseRole: 'SystemAdmin',
        isSystem: true,
        permissions: [{ module: '*', actions: ['*'], scope: 'global' }]
    },
    {
        name: 'OrgAdmin',
        displayName: 'Organization Administrator',
        description: 'Manages organization settings, departments, branches, modules, and users.',
        baseRole: 'OrgAdmin',
        isSystem: true,
        permissions: [{ module: '*', actions: ['*'], scope: 'global' }]
    },
    {
        name: 'DepartmentHead',
        displayName: 'Department Head',
        description: 'Leads assigned department plans, tasks, projects, approvals, and reporting.',
        baseRole: 'DepartmentHead',
        isSystem: true,
        permissions: [
            { module: 'department-planning', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'], scope: 'department' },
            { module: 'task-management', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'], scope: 'department' },
            { module: 'marketing', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'department' },
            { module: 'rnd', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'department' },
            { module: 'leave', actions: ['view', 'approve'], scope: 'department' },
            { module: 'attendance', actions: ['view', 'approve'], scope: 'department' },
            { module: 'probation', actions: ['view', 'edit'], scope: 'department' },
            { module: 'performance', actions: ['view', 'edit', 'approve'], scope: 'department' },
            { module: 'reporting', actions: ['view', 'export'], scope: 'department' },
            { module: 'self-service', actions: ['view', 'create', 'edit'], scope: 'own' }
        ]
    },
    {
        name: 'Manager',
        displayName: 'Manager',
        description: 'Manages team tasks, projects, leave approvals, and reviews within assigned department.',
        baseRole: 'Manager',
        isSystem: true,
        permissions: [
            { module: 'department-planning', actions: ['view', 'create', 'edit', 'export'], scope: 'department' },
            { module: 'task-management', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'department' },
            { module: 'leave', actions: ['view', 'approve'], scope: 'department' },
            { module: 'attendance', actions: ['view', 'approve'], scope: 'department' },
            { module: 'performance', actions: ['view', 'edit'], scope: 'department' },
            { module: 'self-service', actions: ['view', 'create', 'edit'], scope: 'own' }
        ]
    },
    {
        name: 'Supervisor',
        displayName: 'Supervisor',
        description: 'Supervises operational tasks, attendance corrections, and probation feedback.',
        baseRole: 'Supervisor',
        isSystem: true,
        permissions: [
            { module: 'task-management', actions: ['view', 'create', 'edit'], scope: 'department' },
            { module: 'attendance', actions: ['view', 'edit'], scope: 'department' },
            { module: 'probation', actions: ['view', 'edit'], scope: 'department' },
            { module: 'self-service', actions: ['view', 'create', 'edit'], scope: 'own' }
        ]
    },
    {
        name: 'HrOfficer',
        displayName: 'HR Officer',
        description: 'Manages HR operations, employee master, recruitment, onboarding, leave, attendance, insurance, probation, offboarding, and HR documents.',
        baseRole: 'HrOfficer',
        isSystem: true,
        permissions: [
            { module: 'hr-operations', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'], scope: 'global' },
            { module: 'employee-management', actions: ['view', 'create', 'edit', 'delete', 'export'], scope: 'global' },
            { module: 'recruitment', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'onboarding', actions: ['view', 'create', 'edit', 'approve'], scope: 'global' },
            { module: 'leave', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'attendance', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'insurance', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'probation', actions: ['view', 'create', 'edit', 'approve'], scope: 'global' },
            { module: 'performance', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'offboarding', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'awards', actions: ['view', 'create', 'edit', 'approve'], scope: 'global' },
            { module: 'training', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'documents', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'global' },
            { module: 'reporting', actions: ['view', 'export'], scope: 'global' },
            { module: 'self-service', actions: ['view', 'create', 'edit'], scope: 'own' }
        ]
    },
    {
        name: 'Employee',
        displayName: 'Employee',
        description: 'Self-service access to own profile, assigned tasks, leave, attendance, documents, training, and announcements.',
        baseRole: 'Employee',
        isSystem: true,
        permissions: [
            { module: 'self-service', actions: ['view', 'create', 'edit'], scope: 'own' },
            { module: 'task-management', actions: ['view', 'edit'], scope: 'own' },
            { module: 'leave', actions: ['view', 'create'], scope: 'own' },
            { module: 'attendance', actions: ['view', 'create'], scope: 'own' }
        ]
    },
    {
        name: 'ReadOnly',
        displayName: 'Read-Only User',
        description: 'Strictly read-only access to permitted department plans and dashboards.',
        baseRole: 'ReadOnly',
        isSystem: true,
        permissions: [
            { module: 'department-planning', actions: ['view'], scope: 'department' },
            { module: 'reporting', actions: ['view'], scope: 'department' }
        ]
    }
];

async function seedCorePlatform() {
    let org = await Organization.findOne({ isDefault: true });
    if (!org) {
        org = await Organization.create({
            name: process.env.DEFAULT_ORG_NAME || 'Fadna Group',
            code: 'DEFAULT',
            registrationNumber: '',
            email: '',
            phone: '',
            address: '',
            timezone: process.env.DEFAULT_ORG_TIMEZONE || 'Asia/Colombo',
            financialYearStartMonth: 4,
            branches: [{ name: 'Head Office', code: 'HQ', isHeadOffice: true, isActive: true }],
            enabledModules: ALL_MODULE_KEYS,
            isDefault: true
        });
    }

    for (const r of DEFAULT_ROLES) {
        await Role.updateOne(
            { organizationId: org._id, name: r.name },
            { $setOnInsert: { ...r, organizationId: org._id } },
            { upsert: true }
        );
    }

    return { organization: org };
}

module.exports = { seedCorePlatform, DEFAULT_ROLES };
