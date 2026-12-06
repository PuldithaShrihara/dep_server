const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const {
    isAdminRole,
    isDepartmentHeadRole,
    isViewOnlyRole,
    canViewAdminArea,
    canAccessHrConfidential
} = require('../utils/roles');

const authMiddleware = async (req, res, next) => {
    let token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
        token = req.header('x-auth-token');
    }

    if (!token) {
        if (process.env.NODE_ENV !== 'production' && process.env.AUTH_DEV_NO_TOKEN_BYPASS === 'true') {
            const sadmin = await User.findOne({ username: 'sadmin' });
            if (sadmin) {
                req.user = {
                    id: sadmin._id,
                    role: sadmin.role,
                    roleId: sadmin.roleId || null,
                    organizationId: sadmin.organizationId || null,
                    department: sadmin.department,
                    departmentId: sadmin.departmentId || null,
                    employeeId: sadmin.employeeId || null,
                    username: sadmin.username,
                    fullName: sadmin.fullName,
                    email: sadmin.email,
                    status: sadmin.status,
                    tokenVersion: sadmin.tokenVersion || 0
                };
                return next();
            }
        }
        return res.status(401).json({ message: 'No token, authorization denied' });
    }

    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        return res.status(401).json({ message: 'Token is not valid' });
    }

    try {
        const user = await User.findById(decoded.id).select('-password');
        if (!user) {
            return res.status(401).json({ message: 'User not found' });
        }

        if (user.status === 'Inactive' || user.status === 'Locked') {
            return res.status(403).json({ message: 'Account is inactive or locked' });
        }

        if (typeof user.isLocked === 'function' && user.isLocked()) {
            return res.status(403).json({ message: 'Account is temporarily locked' });
        }

        const currentTokenVersion = user.tokenVersion || 0;
        const decodedVersion = decoded.tv ?? decoded.tokenVersion ?? 0;
        if (decodedVersion !== currentTokenVersion) {
            return res.status(401).json({ message: 'Session has been revoked. Please sign in again.' });
        }

        req.user = {
            id: user._id,
            role: user.role,
            roleId: user.roleId || null,
            organizationId: user.organizationId || null,
            department: user.department,
            departmentId: user.departmentId || null,
            employeeId: user.employeeId || null,
            username: user.username,
            fullName: user.fullName,
            email: user.email,
            status: user.status,
            tokenVersion: currentTokenVersion,
            isPlatformAdmin: Boolean(user.isPlatformAdmin) || (isAdminRole(user.role) && !user.organizationId)
        };
        next();
    } catch (err) {
        console.error('authMiddleware user lookup failed:', err);
        return res.status(500).json({ message: 'Authentication service unavailable' });
    }
};

const roleMiddleware = (roles) => {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ message: 'Access denied' });
        }
        next();
    };
};

/** System/Org admins or Admin-department heads may view admin/HR area. */
const requireAdmin = (req, res, next) => {
    if (!canViewAdminArea(req.user)) {
        return res.status(403).json({ message: 'Admin access required' });
    }
    next();
};

/** Only global Admins (not department-scoped heads) may manage users, roles, org settings. */
const requireSuperAdmin = (req, res, next) => {
    if (!req.user || req.user.status !== 'Active' || !isAdminRole(req.user.role)) {
        return res.status(403).json({ message: 'System administrator access required' });
    }
    if (req.user.department && req.user.department !== 'Admin') {
        return res.status(403).json({ message: 'System administrator access required' });
    }
    next();
};

/** HR confidentiality guard for employee/insurance/resignation records. */
const requireHrAccess = (req, res, next) => {
    if (!canAccessHrConfidential(req.user)) {
        return res.status(403).json({ message: 'HR authorization required' });
    }
    next();
};

/** Blocks read-only / User / Employee roles from mutating shared business records. */
const requireNonReadOnly = (req, res, next) => {
    if (!req.user || isViewOnlyRole(req.user.role) || req.user.role === 'Employee') {
        return res.status(403).json({
            message: 'Access denied: Read-only accounts cannot modify records.'
        });
    }
    next();
};

// Admin: full access (unless scoped). Department heads: own department only (must have department). Users/ReadOnly: no mutations.
const departmentEditMiddleware = async (req, res, next) => {
    try {
        if (!req.user || isViewOnlyRole(req.user.role) || req.user.role === 'Employee') {
            return res.status(403).json({
                message: 'Access denied: You have read-only access and cannot create, edit, or delete records.'
            });
        }

        const Department = require('../models/Department');
        const Plan = require('../models/Plan');
        const Product = require('../models/Product');

        let targetDepartment = null;
        const body = req.body || {};
        const deptCandidate = body.department || body.departmentId;

        if (deptCandidate) {
            if (mongoose.Types.ObjectId.isValid(deptCandidate)) {
                targetDepartment = await Department.findById(deptCandidate);
            } else if (typeof deptCandidate === 'string') {
                targetDepartment = await Department.findOne({ name: deptCandidate });
            }
            if (!targetDepartment) {
                return res.status(404).json({ message: 'Department not found' });
            }
        }

        if (req.params.productId && !targetDepartment) {
            if (!mongoose.Types.ObjectId.isValid(req.params.productId)) {
                return res.status(400).json({ message: 'Invalid product id' });
            }
            const product = await Product.findById(req.params.productId);
            if (!product) {
                return res.status(404).json({ message: 'Product not found' });
            }
            if (product.departmentId) {
                targetDepartment = await Department.findById(product.departmentId);
            }
        }

        const planIdCandidate = req.params.id || body.planId;
        if (planIdCandidate && !targetDepartment) {
            if (!mongoose.Types.ObjectId.isValid(planIdCandidate)) {
                return res.status(400).json({ message: 'Invalid plan id' });
            }
            const plan = await Plan.findById(planIdCandidate);
            if (!plan) {
                return res.status(404).json({ message: 'Plan not found' });
            }
            targetDepartment = await Department.findById(plan.department);
            if (!targetDepartment) {
                return res.status(404).json({ message: 'Department not found' });
            }
        }

        if (req.user.department) {
            if (targetDepartment && req.user.department !== targetDepartment.name) {
                return res.status(403).json({
                    message: `Access denied: You can only edit records for ${req.user.department} department`
                });
            }
            if (!isAdminRole(req.user.role) && !isDepartmentHeadRole(req.user.role)) {
                return res.status(403).json({ message: 'Access denied' });
            }
        } else {
            // Without an assigned department, ONLY global Admin roles may edit
            if (!isAdminRole(req.user.role)) {
                return res.status(403).json({
                    message: 'Access denied: A department assignment is required to edit records.'
                });
            }
        }

        next();
    } catch (err) {
        console.error('Department edit middleware error:', err);
        res.status(500).json({ message: 'Authorization check failed' });
    }
};

/** Only platform-level super administrators may manage client workspaces and packages. */
const requirePlatformAdmin = (req, res, next) => {
    if (!req.user || req.user.status !== 'Active' || !req.user.isPlatformAdmin) {
        return res.status(403).json({ message: 'Platform super administrator access required' });
    }
    next();
};

module.exports = {
    authMiddleware,
    roleMiddleware,
    requireAdmin,
    requireSuperAdmin,
    requireSystemAdmin: requireSuperAdmin,
    requirePlatformAdmin,
    requireHrAccess,
    requireNonReadOnly,
    requireWriteAccess: requireNonReadOnly,
    departmentEditMiddleware
};
