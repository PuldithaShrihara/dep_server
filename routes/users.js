const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Department = require('../models/Department');
const { authMiddleware, requireSystemAdmin } = require('../middleware/auth');
const { escapeRegex } = require('../middleware/security');
const { validatePassword } = require('../utils/passwordPolicy');
const { DEPARTMENT_HEAD_ROLES, isAdminRole } = require('../utils/roles');
const { seedDefaultUsers } = require('../utils/seedDefaultUsers');
const { recordAudit } = require('../services/auditService');
const { getOrgScopeFilter, resolveUserOrgId } = require('../utils/orgScope');

const router = express.Router();

const API_ROLES = [
    'Admin',
    'SystemAdmin',
    'OrgAdmin',
    'DepartmentHead',
    'Manager',
    'Supervisor',
    'HrOfficer',
    'Employee',
    'User',
    'ReadOnly',
    'Custom'
];

function normalizeEmail(email) {
    if (email === undefined || email === null) return undefined;
    const t = String(email).trim().toLowerCase();
    return t === '' ? undefined : t;
}

async function ensureSingleDepartmentHead(department, excludeId, allowMultiple) {
    if (allowMultiple || !department) return;
    const filter = {
        department,
        role: { $in: DEPARTMENT_HEAD_ROLES },
        status: 'Active'
    };
    if (excludeId) filter._id = { $ne: excludeId };
    const other = await User.findOne(filter);
    if (other) {
        const err = new Error(`An active department head already exists for ${department}`);
        err.status = 400;
        throw err;
    }
}

async function validateDepartmentForRole(role, department) {
    if (!department || department === 'All Departments') {
        return null;
    }
    if (isAdminRole(role)) {
        const deptDoc = await Department.findOne({ name: department, isArchived: { $ne: true } }).lean();
        return deptDoc?._id || null;
    }
    const deptDoc = await Department.findOne({ name: department, isArchived: { $ne: true } }).lean();
    if (!deptDoc) {
        const allDepts = await Department.find({ isArchived: { $ne: true } }).select('name').lean();
        const validNames = allDepts.map((d) => d.name).join(', ');
        const err = new Error(`A valid active department is required (${validNames || 'none configured'})`);
        err.status = 400;
        throw err;
    }
    return deptDoc._id;
}

// System administrators only for user management
router.use(authMiddleware, requireSystemAdmin);

router.get('/', async (req, res, next) => {
    try {
        const { department, role, status, search, page, limit } = req.query;
        const orgFilter = await getOrgScopeFilter(req);
        const filter = { ...orgFilter };
        if (department && department !== 'all') filter.department = department;
        if (role && role !== 'all') {
            if (role === 'DepartmentHead') {
                filter.role = { $in: DEPARTMENT_HEAD_ROLES };
            } else if (API_ROLES.includes(role)) {
                filter.role = role;
            }
        }
        if (status && status !== 'all') filter.status = status;

        if (search && String(search).trim() !== '') {
            // Safe escaped regex prevents ReDoS
            const searchRegex = new RegExp(escapeRegex(String(search).trim().slice(0, 100)), 'i');
            filter.$or = [
                { username: searchRegex },
                { fullName: searchRegex },
                { email: searchRegex }
            ];
        }

        if (page !== undefined) {
            const pageNum = Math.max(1, parseInt(page, 10) || 1);
            const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
            const skipNum = (pageNum - 1) * limitNum;

            const [totalRecords, data] = await Promise.all([
                User.countDocuments(filter),
                User.find(filter)
                    .select('-password')
                    .populate('roleId', 'name displayName')
                    .sort({ role: 1, username: 1 })
                    .skip(skipNum)
                    .limit(limitNum)
                    .lean()
            ]);

            const totalPages = Math.max(1, Math.ceil(totalRecords / limitNum));
            return res.json({
                data,
                currentPage: pageNum,
                totalPages,
                totalRecords,
                hasNextPage: pageNum < totalPages,
                hasPreviousPage: pageNum > 1
            });
        }

        const users = await User.find(filter)
            .select('-password')
            .populate('roleId', 'name displayName')
            .sort({ role: 1, username: 1 })
            .lean();

        res.json(users);
    } catch (err) {
        next(err);
    }
});

// Safe non-destructive bootstrap (never overwrites existing passwords or roles)
router.post('/seed-defaults', async (req, res, next) => {
    try {
        const summary = await seedDefaultUsers({ forceCreateMissing: false });
        res.json({
            message: 'Default account check completed (existing accounts preserved)',
            ...summary
        });
    } catch (err) {
        next(err);
    }
});

router.get('/:id', async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid user id' });
        }
        const user = await User.findById(req.params.id).select('-password').populate('roleId', 'name displayName permissions');
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.json(user);
    } catch (err) {
        next(err);
    }
});

router.post('/', async (req, res, next) => {
    try {
        const {
            fullName,
            username,
            email,
            password,
            confirmPassword,
            role,
            roleId,
            department,
            branchName,
            employeeId,
            status,
            allowMultipleDepartmentHeads
        } = req.body || {};

        if (!API_ROLES.includes(role)) {
            return res.status(400).json({ message: 'Invalid role' });
        }

        if (!password || (confirmPassword !== undefined && password !== confirmPassword)) {
            return res.status(400).json({ message: 'Password and confirm password must match' });
        }
        const pwdErr = validatePassword(password);
        if (pwdErr) return res.status(400).json({ message: pwdErr });

        const dept = (department === 'All Departments' || !department) ? null : String(department).trim();
        let deptId = null;
        try {
            deptId = await validateDepartmentForRole(role, dept);
        } catch (e) {
            return res.status(e.status || 400).json({ message: e.message });
        }

        const emailNorm = normalizeEmail(email);
        if (emailNorm) {
            const taken = await User.findOne({ email: emailNorm }).lean();
            if (taken) return res.status(409).json({ message: 'Email is already in use' });
        }

        const uname = String(username || '').trim();
        if (!uname) return res.status(400).json({ message: 'Username is required' });

        const exists = await User.findOne({ username: uname }).lean();
        if (exists) return res.status(409).json({ message: 'Username already exists' });

        if (role === 'DepartmentHead') {
            try {
                await ensureSingleDepartmentHead(dept, null, !!allowMultipleDepartmentHeads);
            } catch (e) {
                return res.status(e.status || 400).json({ message: e.message });
            }
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        const doc = await User.create({
            organizationId: req.user.organizationId || null,
            fullName: (fullName && String(fullName).trim()) || '',
            username: uname,
            email: emailNorm,
            password: hashedPassword,
            role,
            roleId: roleId && mongoose.Types.ObjectId.isValid(roleId) ? roleId : null,
            department: dept,
            departmentId: deptId,
            branchName: branchName ? String(branchName).trim() : '',
            employeeId: employeeId && mongoose.Types.ObjectId.isValid(employeeId) ? employeeId : null,
            status: status === 'Inactive' ? 'Inactive' : 'Active'
        });

        await recordAudit({
            req,
            action: 'USER_CREATED',
            module: 'users',
            resourceType: 'User',
            resourceId: doc._id,
            summary: `Created user ${doc.username} (${doc.role})`,
            updatedValues: { username: doc.username, role: doc.role, department: doc.department, status: doc.status }
        });

        const out = doc.toObject();
        delete out.password;
        res.status(201).json(out);
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json({ message: 'Username or email already exists' });
        }
        next(err);
    }
});

router.patch('/:id', async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid user id' });
        }

        if (String(id) === String(req.user.id)) {
            const bodyKeys = Object.keys(req.body || {});
            const risky = bodyKeys.some((k) => ['role', 'status', 'department', 'roleId'].includes(k));
            if (risky) {
                return res.status(400).json({ message: 'You cannot change your own role, department, or status here' });
            }
        }

        const user = await User.findById(id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const prevSnapshot = { role: user.role, department: user.department, status: user.status };

        const {
            fullName,
            username,
            email,
            password,
            confirmPassword,
            role,
            roleId,
            department,
            branchName,
            employeeId,
            status,
            allowMultipleDepartmentHeads
        } = req.body || {};

        let nextRole = user.role;
        let nextDept = user.department;
        let nextStatus = user.status;

        if (fullName !== undefined) user.fullName = String(fullName).trim();
        if (branchName !== undefined) user.branchName = String(branchName).trim();
        if (roleId !== undefined) {
            user.roleId = roleId && mongoose.Types.ObjectId.isValid(roleId) ? roleId : null;
        }
        if (employeeId !== undefined) {
            user.employeeId = employeeId && mongoose.Types.ObjectId.isValid(employeeId) ? employeeId : null;
        }

        if (username !== undefined) {
            const uname = String(username).trim();
            if (!uname) return res.status(400).json({ message: 'Username is required' });
            const taken = await User.findOne({ username: uname, _id: { $ne: user._id } }).lean();
            if (taken) return res.status(409).json({ message: 'Username already exists' });
            user.username = uname;
        }

        if (email !== undefined) {
            const emailNorm = normalizeEmail(email);
            if (emailNorm) {
                const taken = await User.findOne({ email: emailNorm, _id: { $ne: user._id } }).lean();
                if (taken) return res.status(409).json({ message: 'Email is already in use' });
                user.email = emailNorm;
            } else {
                user.email = undefined;
            }
        }

        if (role !== undefined) {
            if (!API_ROLES.includes(role)) {
                return res.status(400).json({ message: 'Invalid role' });
            }
            nextRole = role;
        }
        if (department !== undefined) {
            nextDept = department === '' || department === null ? null : String(department).trim();
        }
        if (status !== undefined) {
            if (!['Active', 'Inactive', 'Locked'].includes(status)) {
                return res.status(400).json({ message: 'Invalid status' });
            }
            nextStatus = status;
        }

        let deptId = user.departmentId;
        try {
            const normalizedDept = (nextDept === 'All Departments' || !nextDept) ? null : nextDept;
            deptId = await validateDepartmentForRole(nextRole, normalizedDept);
            nextDept = normalizedDept;
        } catch (e) {
            return res.status(e.status || 400).json({ message: e.message });
        }

        if (nextRole === 'DepartmentHead' && nextStatus === 'Active') {
            try {
                await ensureSingleDepartmentHead(nextDept, user._id, !!allowMultipleDepartmentHeads);
            } catch (e) {
                return res.status(e.status || 400).json({ message: e.message });
            }
        }

        const shouldRevoke = nextStatus !== 'Active' || nextRole !== user.role || nextDept !== user.department;

        user.role = nextRole;
        user.department = nextDept;
        user.departmentId = deptId;
        user.status = nextStatus;

        if (nextStatus === 'Active') {
            user.failedLoginAttempts = 0;
            user.lockUntil = null;
        }

        if (password) {
            if (confirmPassword !== undefined && password !== confirmPassword) {
                return res.status(400).json({ message: 'Password and confirm password must match' });
            }
            const pwdErr = validatePassword(password);
            if (pwdErr) return res.status(400).json({ message: pwdErr });
            user.password = await bcrypt.hash(password, 12);
            user.passwordChangedAt = new Date();
            user.tokenVersion = (user.tokenVersion || 0) + 1;
        } else if (shouldRevoke) {
            user.tokenVersion = (user.tokenVersion || 0) + 1;
        }

        await user.save();

        await recordAudit({
            req,
            action: 'USER_UPDATED',
            module: 'users',
            resourceType: 'User',
            resourceId: user._id,
            summary: `Updated user ${user.username}`,
            previousValues: prevSnapshot,
            updatedValues: { role: user.role, department: user.department, status: user.status }
        });

        const out = user.toObject();
        delete out.password;
        res.json(out);
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json({ message: 'Username or email already exists' });
        }
        next(err);
    }
});

router.post('/:id/reset-password', async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid user id' });
        }

        const { newPassword, confirmPassword } = req.body || {};
        if (!newPassword || newPassword !== confirmPassword) {
            return res.status(400).json({ message: 'New password and confirmation must match' });
        }
        const pwdErr = validatePassword(newPassword);
        if (pwdErr) return res.status(400).json({ message: pwdErr });

        const user = await User.findById(id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        user.password = await bcrypt.hash(newPassword, 12);
        user.passwordChangedAt = new Date();
        user.failedLoginAttempts = 0;
        user.lockUntil = null;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();

        await recordAudit({
            req,
            action: 'ADMIN_PASSWORD_RESET',
            module: 'users',
            resourceType: 'User',
            resourceId: user._id,
            summary: `Admin reset password and revoked sessions for ${user.username}`
        });

        res.json({ message: 'Password reset successfully and existing sessions revoked' });
    } catch (err) {
        next(err);
    }
});

router.post('/:id/revoke-sessions', async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid user id' });
        }
        const user = await User.findByIdAndUpdate(id, { $inc: { tokenVersion: 1 } }, { new: true });
        if (!user) return res.status(404).json({ message: 'User not found' });

        await recordAudit({
            req,
            action: 'SESSIONS_REVOKED',
            module: 'users',
            resourceType: 'User',
            resourceId: user._id,
            summary: `Revoked all active sessions for ${user.username}`
        });

        res.json({ message: 'All active sessions revoked for user' });
    } catch (err) {
        next(err);
    }
});

router.delete('/:id', async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid user id' });
        }
        if (String(id) === String(req.user.id)) {
            return res.status(400).json({ message: 'You cannot delete your own account' });
        }

        const user = await User.findByIdAndDelete(id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        await recordAudit({
            req,
            action: 'USER_DELETED',
            module: 'users',
            resourceType: 'User',
            resourceId: id,
            summary: `Deleted user ${user.username}`
        });

        res.json({ message: 'User deleted' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
