/**
 * Authoritative Hierarchical Module & Feature Registry (Categories A-H)
 * Used by both the Business Plan Builder UI and backend provisioning/validation.
 * Only verified, implemented features are marked `available: true`.
 */

const MODULE_CATEGORIES = [
    {
        id: 'core',
        code: 'A',
        name: 'Core Administration',
        description: 'Mandatory security, organization profile, user accounts, RBAC, and audit logging.',
        mandatory: true,
        modules: [
            {
                key: 'core-administration',
                name: 'Core Administration & Security',
                mandatory: true,
                available: true,
                dependencies: [],
                summary: 'Authentication, RBAC permissions, organization settings, audit logs, and secure file access.',
                businessPurpose: 'Provides enterprise security, user management, and organization-level data isolation.',
                typicalUsers: ['Organization Admin', 'IT Security'],
                benefits: ['Zero cross-tenant data leakage', 'Full audit trail', 'Role-based access control'],
                previewType: 'core_admin',
                features: [
                    { key: 'core.auth', name: 'Authentication & Session Security', available: true, mandatory: true, summary: 'JWT auth, brute-force lockout, token revocation, password policy.' },
                    { key: 'core.users', name: 'User & Role Management', available: true, mandatory: true, summary: 'Create/edit users, assign roles, configure department scopes.' },
                    { key: 'core.org', name: 'Organization & Branch Settings', available: true, mandatory: true, summary: 'Company profile, branding, working hours, holidays, branches.' },
                    { key: 'core.audit', name: 'Centralized Audit Logging', available: true, mandatory: true, summary: 'Tamper-evident activity trail across all modules.' }
                ]
            }
        ]
    },
    {
        id: 'planning',
        code: 'B',
        name: 'Department Planning',
        description: 'Monthly, quarterly, and annual department plans with tasks, KPIs, and approvals.',
        mandatory: false,
        modules: [
            {
                key: 'department-planning',
                name: 'Department Planning & Monitoring',
                mandatory: false,
                available: true,
                dependencies: [],
                summary: 'Plan creation, task tracking, KPI monitoring, and multi-stage plan approval workflows.',
                businessPurpose: 'Aligns department execution with organizational goals and tracks completion percentages.',
                typicalUsers: ['Department Heads', 'Managers', 'Executives'],
                benefits: ['Standardized progress tracking', 'Historical plan retention', 'Approval accountability'],
                previewType: 'department_planning',
                features: [
                    { key: 'plan.monthly', name: 'Monthly, Quarterly & Annual Plans', available: true, summary: 'Structured department plan sheets across periods.' },
                    { key: 'plan.approval', name: 'Plan Submission & Approval Workflow', available: true, summary: 'Submit, approve, or request revisions with manager feedback.' },
                    { key: 'plan.kpi', name: 'KPI & Progress Monitoring', available: true, summary: 'Real-time completion percentage and KPI tracking.' }
                ]
            }
        ]
    },
    {
        id: 'projects',
        code: 'C',
        name: 'Project & Task Management',
        description: 'Cross-functional projects, milestones, nested tasks, and multi-view workspaces.',
        mandatory: false,
        modules: [
            {
                key: 'task-management',
                name: 'Task & Project Management',
                mandatory: false,
                available: true,
                dependencies: [],
                summary: 'Unified task engine with Table, Kanban, Calendar, and Timeline views.',
                businessPurpose: 'Coordinates deliverables, deadlines, subtasks, and team workload in one workspace.',
                typicalUsers: ['Project Managers', 'Team Leads', 'Employees'],
                benefits: ['Shared task engine across modules', 'Automatic parent-child progress rollup', 'Milestone tracking'],
                previewType: 'task_management',
                features: [
                    { key: 'task.projects', name: 'Projects & Milestones', available: true, summary: 'Organize work into projects with target milestones.' },
                    { key: 'task.views', name: 'Table, Kanban, Calendar & Timeline Views', available: true, summary: 'Switch views on the same live task records.' },
                    { key: 'task.subtasks', name: 'Nested Subtasks & Comments', available: true, summary: 'Break down complex work with activity history.' }
                ]
            }
        ]
    },
    {
        id: 'marketing',
        code: 'D',
        name: 'Marketing Management',
        description: 'Client management, campaigns, content calendars, approvals, and ROI metrics.',
        mandatory: false,
        modules: [
            {
                key: 'marketing',
                name: 'Marketing Operations Hub',
                mandatory: false,
                available: true,
                dependencies: ['department-planning', 'task-management'],
                summary: 'End-to-end marketing client, campaign, content calendar, and approval workflow.',
                businessPurpose: 'Tracks marketing spend, leads, content approvals, and product catalogue associations.',
                typicalUsers: ['Marketing Managers', 'Designers', 'Content Creators'],
                benefits: ['8-stage content approval workflow', 'Cost-per-lead & budget tracking', 'Product catalogue integration'],
                previewType: 'marketing',
                features: [
                    { key: 'mkt.clients', name: 'Client & Brand Management', available: true, summary: 'Register marketing clients, packages, and account managers.' },
                    { key: 'mkt.campaigns', name: 'Campaigns & Performance Metrics', available: true, summary: 'Track budget, ad spend, impressions, clicks, and leads.' },
                    { key: 'mkt.content', name: 'Content Calendar & 8-Stage Approval', available: true, summary: 'Internal and client review workflow with revision history.' },
                    { key: 'mkt.products', name: 'Product Catalogue & Metrics', available: true, summary: 'Manage product images, budgets, and monthly targets.' }
                ]
            }
        ]
    },
    {
        id: 'rnd',
        code: 'E',
        name: 'R&D Management',
        description: 'Research projects, formulation stages, experiments, samples, and lab tests.',
        mandatory: false,
        modules: [
            {
                key: 'rnd',
                name: 'Research & Development Hub',
                mandatory: false,
                available: true,
                dependencies: ['department-planning'],
                summary: 'Structured R&D pipeline from ideation to formulation, testing, and launch.',
                businessPurpose: 'Governs product innovation, lab experiment records, sample batches, and research costs.',
                typicalUsers: ['R&D Scientists', 'Lab Technicians', 'Quality Managers'],
                benefits: ['Traceable experiment & sample logs', 'Quality test pass/fail tracking', 'Research cost visibility'],
                previewType: 'rnd',
                features: [
                    { key: 'rnd.projects', name: 'R&D Projects & Stage Pipeline', available: true, summary: 'Track projects from Ideation through Pilot and Launch.' },
                    { key: 'rnd.experiments', name: 'Experiments, Samples & Lab Tests', available: true, summary: 'Record hypotheses, batch codes, and quality standards.' }
                ]
            }
        ]
    },
    {
        id: 'employees',
        code: 'F',
        name: 'Employee Management',
        description: 'Centralized employee master database, SL NIC parser, and CSV bulk import.',
        mandatory: false,
        modules: [
            {
                key: 'employee-management',
                name: 'Employee Master Database',
                mandatory: false,
                available: true,
                dependencies: [],
                summary: 'Single source of truth for employee profiles, employment history, and bulk import/export.',
                businessPurpose: 'Eliminates disconnected employee spreadsheets and enforces HR confidentiality.',
                typicalUsers: ['HR Officers', 'Department Heads', 'System Admins'],
                benefits: ['Sri Lankan NIC auto-parsing', 'Duplicate prevention', 'Employment history audit trail'],
                previewType: 'employees',
                features: [
                    { key: 'emp.directory', name: 'Employee Directory & 360° Profiles', available: true, summary: 'Searchable directory with confidential field protection.' },
                    { key: 'emp.nic', name: 'Sri Lankan NIC Parser', available: true, summary: 'Extracts DOB & gender from 9+V/X and 12-digit NICs.' },
                    { key: 'emp.import', name: 'Bulk CSV Import with Preview', available: true, summary: 'Validates rows and detects duplicates before committing.' }
                ]
            }
        ]
    },
    {
        id: 'hrms',
        code: 'G',
        name: 'Human Resource Management',
        description: 'Complete employee lifecycle from recruitment and onboarding through offboarding.',
        mandatory: false,
        modules: [
            {
                key: 'hr-operations',
                name: 'HR Operations Hub',
                mandatory: false,
                available: true,
                dependencies: [],
                summary: 'Monthly HR function checklists, custom HR tasks, and completion analytics.',
                businessPurpose: 'Tracks recurring monthly HR deliverables across officers and function areas.',
                typicalUsers: ['HR Officers', 'HR Manager'],
                benefits: ['Historical completion preservation', 'Officer performance metrics'],
                previewType: 'hr_operations',
                features: [
                    { key: 'hrops.board', name: 'HR Task Hub & Checklists', available: true, summary: 'Monthly HR areas, tasks, remarks, and completion tracking.' }
                ]
            },
            {
                key: 'recruitment',
                name: 'Recruitment Management',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Vacancies, candidate pipeline, interviews, and 1-click conversion to Employee.',
                businessPurpose: 'Streamlines hiring and converts accepted candidates into employees without re-entry.',
                typicalUsers: ['HR Officers', 'Hiring Managers'],
                benefits: ['9-stage configurable pipeline', 'Zero-duplication employee conversion'],
                previewType: 'recruitment',
                features: [
                    { key: 'rec.vacancies', name: 'Vacancies & Candidate Pipeline', available: true, summary: 'Track applicants from Application Received to Offer Accepted.' },
                    { key: 'rec.convert', name: 'Candidate-to-Employee Conversion', available: true, summary: 'Creates Employee Master & Onboarding checklist in one step.' }
                ]
            },
            {
                key: 'onboarding',
                name: 'Employee Onboarding',
                mandatory: false,
                available: true,
                dependencies: ['employee-management', 'task-management'],
                summary: 'Structured onboarding checklists for documents, insurance, IT, and orientation.',
                businessPurpose: 'Ensures every new hire completes required compliance and setup steps.',
                typicalUsers: ['HR Officers', 'IT', 'Department Heads'],
                benefits: ['Standardized new-hire checklists', 'HR completion sign-off'],
                previewType: 'onboarding',
                features: [
                    { key: 'onb.checklist', name: 'Onboarding Checklists & Approvals', available: true, summary: 'Track document collection, orientation, and probation start.' }
                ]
            },
            {
                key: 'leave',
                name: 'Leave Management',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Configurable leave types, balances, conflict detection, and manager approvals.',
                businessPurpose: 'Automates leave requests, balance calculations, and department leave visibility.',
                typicalUsers: ['Employees', 'Managers', 'HR Officers'],
                benefits: ['Automatic overlap prevention', 'Real-time entitlement balances'],
                previewType: 'leave',
                features: [
                    { key: 'leave.policies', name: 'Leave Policies & Balances', available: true, summary: 'Annual, Casual, Medical, No-Pay & half-day rules.' },
                    { key: 'leave.workflow', name: 'Request & Approval Workflow', available: true, summary: 'Submit, review, approve/reject with notifications.' }
                ]
            },
            {
                key: 'attendance',
                name: 'Attendance Management',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Check-in/out, shift rules, working hours, late minutes, and overtime calculation.',
                businessPurpose: 'Tracks daily attendance and prepares structured data for future payroll.',
                typicalUsers: ['Employees', 'Supervisors', 'HR Officers'],
                benefits: ['Automated late & overtime calculation', 'Biometric webhook readiness'],
                previewType: 'attendance',
                features: [
                    { key: 'att.checkin', name: 'Check-In / Check-Out & Shifts', available: true, summary: 'Self-service or manual attendance with shift grace rules.' },
                    { key: 'att.biometric', name: 'Biometric Device Webhook (Configurable)', available: true, summary: 'Ready for external hardware via BIOMETRIC_WEBHOOK_SECRET.' }
                ]
            },
            {
                key: 'insurance',
                name: 'Insurance Management',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Insurance policies, member enrollment, claims tracking, and renewal alerts.',
                businessPurpose: 'Manages employee life, health, and general insurance coverage.',
                typicalUsers: ['HR Officers', 'Admin'],
                benefits: ['Policy expiry monitoring', 'Claim approval tracking'],
                previewType: 'insurance',
                features: [
                    { key: 'ins.policies', name: 'Policies, Enrollment & Claims', available: true, summary: 'Enroll members and track claim settlements.' }
                ]
            },
            {
                key: 'probation',
                name: 'Probation Management',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Probation end tracking, supervisor/HR reviews, extensions, and confirmations.',
                businessPurpose: 'Prevents missed probation reviews and automates confirmation status updates.',
                typicalUsers: ['Supervisors', 'HR Officers'],
                benefits: ['Automated 14-day probation alerts', 'One-click confirmation update'],
                previewType: 'probation',
                features: [
                    { key: 'prob.reviews', name: 'Probation Reviews & Confirmation', available: true, summary: 'Confirm, extend, or record feedback.' }
                ]
            },
            {
                key: 'performance',
                name: 'Performance Management',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Objectives, KPIs, self/supervisor/HR evaluations, and development goals.',
                businessPurpose: 'Provides structured performance review cycles without arbitrary auto-ratings.',
                typicalUsers: ['Employees', 'Managers', 'HR Officers'],
                benefits: ['Multi-stage evaluation workflow', 'PIP & goal tracking'],
                previewType: 'performance',
                features: [
                    { key: 'perf.cycles', name: 'Evaluation Cycles & Ratings', available: true, summary: 'Self, supervisor, and HR evaluation stages.' }
                ]
            },
            {
                key: 'offboarding',
                name: 'Employee Offboarding',
                mandatory: false,
                available: true,
                dependencies: ['employee-management', 'task-management'],
                summary: 'Resignation workflow, clearance checklist, and scheduled account deactivation.',
                businessPurpose: 'Ensures compliant exit clearance without prematurely locking active users.',
                typicalUsers: ['HR Officers', 'Department Heads'],
                benefits: ['6-point exit clearance', 'Scheduled deactivation on final working date'],
                previewType: 'offboarding',
                features: [
                    { key: 'offb.clearance', name: 'Exit Clearance & Scheduled Deactivation', available: true, summary: 'Track handovers, assets, insurance removal, and settlement.' }
                ]
            },
            {
                key: 'awards',
                name: 'Awards & Incentives',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Award nominations, recognition categories, and authorized approvals.',
                businessPurpose: 'Tracks employee recognition and requires explicit approval before incentives.',
                typicalUsers: ['Managers', 'HR Officers'],
                benefits: ['Approval-gated recognition', 'Historical award log'],
                previewType: 'awards',
                features: [
                    { key: 'awd.nominations', name: 'Nominations & Approvals', available: true, summary: 'Best employee, attendance, and long-service awards.' }
                ]
            },
            {
                key: 'training',
                name: 'Training & Development',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Training programs, participant enrollment, completion tracking, and skills.',
                businessPurpose: 'Upskills employees and links training records to employee profiles.',
                typicalUsers: ['HR Officers', 'Managers'],
                benefits: ['Training cost & completion tracking', 'Skill development records'],
                previewType: 'training',
                features: [
                    { key: 'trn.programs', name: 'Training Programs & Attendance', available: true, summary: 'Schedule sessions and issue completion records.' }
                ]
            },
            {
                key: 'self-service',
                name: 'Employee Self-Service Portal',
                mandatory: false,
                available: true,
                dependencies: ['employee-management'],
                summary: 'Employee portal for own tasks, leave requests, attendance check-in, and documents.',
                businessPurpose: 'Reduces HR administrative load while strictly isolating employee records.',
                typicalUsers: ['All Employees'],
                benefits: ['Strict record-ownership isolation', 'Self-service check-in & leave'],
                previewType: 'self_service',
                features: [
                    { key: 'ess.portal', name: 'My Profile, Tasks, Leave & Attendance', available: true, summary: 'Scoped strictly to the logged-in employee.' }
                ]
            }
        ]
    },
    {
        id: 'automation',
        code: 'H',
        name: 'Automation, Documents & Reporting',
        description: 'Scheduled jobs, notifications, PDF/DOCX generation, and multi-format reports.',
        mandatory: false,
        modules: [
            {
                key: 'documents',
                name: 'Document Generation & Vault',
                mandatory: false,
                available: true,
                dependencies: [],
                summary: 'Template-driven PDF, DOCX, and HTML document generation with protected vault.',
                businessPurpose: 'Generates appointment, confirmation, service, and clearance letters from verified records.',
                typicalUsers: ['HR Officers', 'System Admins'],
                benefits: ['Real PDF & DOCX binary generation', 'Approval workflow & history'],
                previewType: 'documents',
                features: [
                    { key: 'doc.generate', name: 'PDF & DOCX Letter Generator', available: true, summary: 'Dynamic {{variable}} substitution with company branding.' },
                    { key: 'doc.vault', name: 'Protected File & Document Vault', available: true, summary: 'Magic-byte validated uploads & confidential download guards.' }
                ]
            },
            {
                key: 'automation',
                name: 'Automation & Notifications',
                mandatory: false,
                available: true,
                dependencies: [],
                summary: 'DB-locked scheduled jobs, deadline reminders, and in-app/email notifications.',
                businessPurpose: 'Automates monthly plan rollovers, overdue task alerts, and probation reminders.',
                typicalUsers: ['System Admins', 'Managers'],
                benefits: ['Idempotent job locking', 'Duplicate notification prevention'],
                previewType: 'automation',
                features: [
                    { key: 'auto.jobs', name: 'Scheduled Automation Engine', available: true, summary: 'Monthly plan rollover, overdue monitor, and HR alerts.' },
                    { key: 'auto.notifications', name: 'In-App Notification Center & Email Hook', available: true, summary: 'Bell alerts + Resend/Webhook email adapter.' }
                ]
            },
            {
                key: 'reporting',
                name: 'Reporting & Analytics',
                mandatory: false,
                available: true,
                dependencies: [],
                summary: 'Executive dashboards and permission-aware CSV, Excel, and PDF exports.',
                businessPurpose: 'Provides real-time departmental, task, and HR insights for leadership.',
                typicalUsers: ['Executives', 'Department Heads', 'HR Officers'],
                benefits: ['Real-time DB aggregations', 'CSV, Excel & PDF exports'],
                previewType: 'reporting',
                features: [
                    { key: 'rep.analytics', name: 'Executive & Department Dashboards', available: true, summary: 'Live completion rates, overdue counts, and workload.' },
                    { key: 'rep.exports', name: 'CSV, Excel & PDF Exports', available: true, summary: 'Respects department and HR confidentiality boundaries.' }
                ]
            }
        ]
    }
];

const DEFAULT_PACKAGE_TEMPLATES = [
    {
        name: 'Department Planning Package',
        packageType: 'DepartmentPlanning',
        description: 'Core administration, department planning, task management, and reporting.',
        selectedModules: ['core-administration', 'department-planning', 'task-management', 'reporting'],
        selectedFeatures: ['core.auth', 'core.users', 'core.org', 'core.audit', 'plan.monthly', 'plan.approval', 'plan.kpi', 'task.projects', 'task.views', 'rep.analytics', 'rep.exports']
    },
    {
        name: 'Marketing Agency Package',
        packageType: 'Marketing',
        description: 'Marketing operations, campaigns, content calendar, projects, and reporting.',
        selectedModules: ['core-administration', 'department-planning', 'task-management', 'marketing', 'reporting'],
        selectedFeatures: ['core.auth', 'core.users', 'core.org', 'core.audit', 'mkt.clients', 'mkt.campaigns', 'mkt.content', 'mkt.products', 'task.projects', 'task.views', 'rep.analytics']
    },
    {
        name: 'Basic HRMS Package',
        packageType: 'BasicHRMS',
        description: 'Employee master database, HR operations, leave, attendance, and self-service.',
        selectedModules: ['core-administration', 'employee-management', 'hr-operations', 'leave', 'attendance', 'self-service', 'reporting'],
        selectedFeatures: ['core.auth', 'core.users', 'core.org', 'core.audit', 'emp.directory', 'emp.nic', 'hrops.board', 'leave.policies', 'leave.workflow', 'att.checkin', 'ess.portal', 'rep.analytics']
    },
    {
        name: 'Advanced HRMS Suite',
        packageType: 'AdvancedHRMS',
        description: 'Full employee lifecycle: recruitment, onboarding, leave, attendance, insurance, probation, performance, offboarding, awards, training & documents.',
        selectedModules: ['core-administration', 'task-management', 'employee-management', 'hr-operations', 'recruitment', 'onboarding', 'leave', 'attendance', 'insurance', 'probation', 'performance', 'offboarding', 'awards', 'training', 'self-service', 'documents', 'automation', 'reporting'],
        selectedFeatures: []
    },
    {
        name: 'R&D Management Package',
        packageType: 'RnD',
        description: 'R&D projects, lab experiments, sample tracking, planning, and reporting.',
        selectedModules: ['core-administration', 'department-planning', 'task-management', 'rnd', 'employee-management', 'reporting'],
        selectedFeatures: ['core.auth', 'core.users', 'core.org', 'core.audit', 'rnd.projects', 'rnd.experiments', 'task.projects', 'emp.directory', 'rep.analytics']
    },
    {
        name: 'Integrated Business Management Suite',
        packageType: 'IntegratedSuite',
        description: 'All verified Phase 1-5 business, planning, marketing, R&D, HRMS, automation, and reporting modules.',
        selectedModules: MODULE_CATEGORIES.flatMap((c) => c.modules.map((m) => m.key)),
        selectedFeatures: MODULE_CATEGORIES.flatMap((c) => c.modules.flatMap((m) => m.features.map((f) => f.key)))
    }
];

function getModuleMap() {
    const map = new Map();
    for (const cat of MODULE_CATEGORIES) {
        for (const mod of cat.modules) {
            map.set(mod.key, mod);
        }
    }
    return map;
}

/**
 * Validates selected modules & features against the authoritative registry,
 * enforces mandatory core modules, and resolves transitive dependencies.
 */
function validateAndResolvePackageSelection(selectedModules = [], selectedFeatures = []) {
    const modMap = getModuleMap();
    const errors = [];
    const requested = new Set(Array.isArray(selectedModules) ? selectedModules : []);
    const resolved = new Set(['core-administration']);
    const addedDependencies = [];

    for (const key of requested) {
        const mod = modMap.get(key);
        if (!mod) {
            errors.push(`Unknown module key: ${key}`);
            continue;
        }
        if (!mod.available) {
            errors.push(`Module "${mod.name}" is not available for commercial provisioning.`);
            continue;
        }
        resolved.add(key);
    }

    // Resolve transitive dependencies
    let changed = true;
    while (changed) {
        changed = false;
        for (const key of Array.from(resolved)) {
            const mod = modMap.get(key);
            if (!mod) continue;
            for (const dep of mod.dependencies || []) {
                if (!resolved.has(dep)) {
                    resolved.add(dep);
                    addedDependencies.push({ module: dep, requiredBy: key });
                    changed = true;
                }
            }
        }
    }

    // Filter selectedFeatures to only those belonging to resolved modules
    const validFeatureSet = new Set();
    for (const key of resolved) {
        const mod = modMap.get(key);
        if (!mod) continue;
        for (const f of mod.features || []) {
            if (f.mandatory) validFeatureSet.add(f.key);
        }
    }
    for (const fKey of Array.isArray(selectedFeatures) ? selectedFeatures : []) {
        for (const key of resolved) {
            const mod = modMap.get(key);
            if (mod?.features?.some((f) => f.key === fKey && f.available)) {
                validFeatureSet.add(fKey);
            }
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        resolvedModules: Array.from(resolved),
        addedDependencies,
        resolvedFeatures: Array.from(validFeatureSet)
    };
}

module.exports = {
    MODULE_CATEGORIES,
    DEFAULT_PACKAGE_TEMPLATES,
    validateAndResolvePackageSelection
};
