const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { authMiddleware, requireSystemAdmin } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/security');
const { validatePassword } = require('../utils/passwordPolicy');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

const MAX_FAILED_ATTEMPTS = parseInt(process.env.AUTH_MAX_FAILED_ATTEMPTS || '5', 10);
const LOCK_DURATION_MS = parseInt(process.env.AUTH_LOCK_DURATION_MS || String(15 * 60 * 1000), 10);
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';

const loginRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: parseInt(process.env.AUTH_LOGIN_RATE_LIMIT || '25', 10),
    message: 'Too many login attempts. Please wait before trying again.'
});

const forgotPasswordLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many password reset requests. Please try again later.'
});

function userPublicFields(user) {
    return {
        id: user._id,
        username: user.username,
        role: user.role,
        department: user.department,
        departmentId: user.departmentId || null,
        branchName: user.branchName || '',
        organizationId: user.organizationId || null,
        employeeId: user.employeeId || null,
        fullName: user.fullName || '',
        email: user.email || '',
        status: user.status || 'Active',
        mfaEnabled: Boolean(user.mfaEnabled),
        mfaMethod: user.mfaMethod || 'none',
        isPlatformAdmin: Boolean(user.isPlatformAdmin) || (['Admin', 'SystemAdmin', 'OrgAdmin'].includes(user.role) && !user.organizationId),
        mustChangePassword: Boolean(user.mustChangePassword),
        lastLoginAt: user.lastLoginAt || null,
        notificationPreferences: user.notificationPreferences || {
            inApp: true,
            email: true,
            taskReminders: true,
            hrAlerts: true,
            reports: true
        }
    };
}

function signAuthToken(user) {
    return jwt.sign(
        {
            id: user._id,
            role: user.role,
            department: user.department || null,
            orgId: user.organizationId || null,
            tv: user.tokenVersion || 0
        },
        process.env.JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );
}

// Legacy register endpoint: strictly system admin only
router.post('/register', authMiddleware, requireSystemAdmin, async (req, res, next) => {
    try {
        const { username, password, role, department, fullName, email, status } = req.body || {};
        const uname = String(username || '').trim();
        if (!uname) return res.status(400).json({ message: 'Username is required' });

        const pwdErr = validatePassword(password);
        if (pwdErr) return res.status(400).json({ message: pwdErr });

        const hashedPassword = await bcrypt.hash(password, 12);
        const doc = await User.create({
            username: uname,
            password: hashedPassword,
            role: role || 'User',
            department: department || null,
            fullName: String(fullName || '').trim(),
            email: email ? String(email).trim().toLowerCase() : undefined,
            status: status === 'Inactive' ? 'Inactive' : 'Active',
            organizationId: req.user.organizationId || null
        });

        await recordAudit({
            req,
            action: 'USER_REGISTER',
            module: 'auth',
            resourceType: 'User',
            resourceId: doc._id,
            summary: `Created user ${doc.username} with role ${doc.role}`
        });

        res.status(201).json({ message: 'User created', user: userPublicFields(doc) });
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json({ message: 'Username or email already exists' });
        }
        next(err);
    }
});

// Login with brute-force protection & generic error messages (prevents account enumeration)
router.post('/login', loginRateLimiter, async (req, res, next) => {
    try {
        const { username, password } = req.body || {};
        const cleanUsername = String(username || '').trim();
        if (!cleanUsername || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Username and password are required' });
        }

        const user = await User.findOne({ username: cleanUsername });
        if (!user) {
            // Constant-ish work to reduce timing side channel
            await bcrypt.compare(password, '$2b$10$invalidhashplaceholderinvalidhashplace');
            await recordAudit({
                req,
                action: 'LOGIN_FAILED',
                module: 'auth',
                summary: `Failed login attempt for unknown username`,
                result: 'failure'
            });
            return res.status(401).json({ message: 'Invalid username or password' });
        }

        if (user.status === 'Inactive') {
            await recordAudit({
                req,
                user,
                action: 'LOGIN_DENIED_INACTIVE',
                module: 'auth',
                resourceType: 'User',
                resourceId: user._id,
                summary: 'Inactive account attempted login',
                result: 'denied'
            });
            return res.status(403).json({ message: 'Account is inactive. Contact your administrator.' });
        }

        if (user.isLocked()) {
            const waitMin = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
            return res.status(423).json({
                message: `Account temporarily locked due to repeated failed attempts. Try again in ${waitMin} minute(s).`
            });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
            if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
                user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
            }
            await user.save();
            await recordAudit({
                req,
                user,
                action: 'LOGIN_FAILED',
                module: 'auth',
                resourceType: 'User',
                resourceId: user._id,
                summary: `Invalid password attempt (${user.failedLoginAttempts}/${MAX_FAILED_ATTEMPTS})`,
                result: 'failure'
            });
            return res.status(401).json({ message: 'Invalid username or password' });
        }

        // Successful login: reset lockout counters
        user.failedLoginAttempts = 0;
        user.lockUntil = null;
        user.lastLoginAt = new Date();
        await user.save();

        const token = signAuthToken(user);

        await recordAudit({
            req,
            user,
            action: 'LOGIN_SUCCESS',
            module: 'auth',
            resourceType: 'User',
            resourceId: user._id,
            summary: `User ${user.username} logged in`
        });

        res.json({
            token,
            expiresIn: JWT_EXPIRES_IN,
            user: userPublicFields(user)
        });
    } catch (err) {
        next(err);
    }
});

// Logout & revoke active sessions via tokenVersion increment
router.post('/logout', authMiddleware, async (req, res, next) => {
    try {
        await User.findByIdAndUpdate(req.user.id, { $inc: { tokenVersion: 1 } });
        await recordAudit({
            req,
            action: 'LOGOUT',
            module: 'auth',
            resourceType: 'User',
            resourceId: req.user.id,
            summary: `User ${req.user.username} logged out and revoked active tokens`
        });
        res.json({ message: 'Logged out successfully' });
    } catch (err) {
        next(err);
    }
});

// Change password (authenticated user)
router.post('/change-password', authMiddleware, async (req, res, next) => {
    try {
        const { currentPassword, newPassword, confirmPassword } = req.body || {};
        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: 'Current password and new password are required' });
        }
        if (confirmPassword !== undefined && newPassword !== confirmPassword) {
            return res.status(400).json({ message: 'New password and confirmation must match' });
        }
        const pwdErr = validatePassword(newPassword);
        if (pwdErr) return res.status(400).json({ message: pwdErr });

        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const validCurrent = await bcrypt.compare(currentPassword, user.password);
        if (!validCurrent) {
            return res.status(400).json({ message: 'Current password is incorrect' });
        }

        const sameAsOld = await bcrypt.compare(newPassword, user.password);
        if (sameAsOld) {
            return res.status(400).json({ message: 'New password must be different from your current password' });
        }

        user.password = await bcrypt.hash(newPassword, 12);
        user.passwordChangedAt = new Date();
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();

        const freshToken = signAuthToken(user);

        await recordAudit({
            req,
            action: 'PASSWORD_CHANGED',
            module: 'auth',
            resourceType: 'User',
            resourceId: user._id,
            summary: 'User changed own password and rotated session token'
        });

        res.json({
            message: 'Password updated successfully. Other sessions have been signed out.',
            token: freshToken
        });
    } catch (err) {
        next(err);
    }
});

// Forgot password: always returns generic message to avoid user enumeration
router.post('/forgot-password', forgotPasswordLimiter, async (req, res, next) => {
    try {
        const { identifier } = req.body || {};
        const queryVal = String(identifier || req.body?.email || req.body?.username || '').trim();
        if (!queryVal) {
            return res.status(400).json({ message: 'Email or username is required' });
        }

        const user = await User.findOne({
            $or: [{ email: queryVal.toLowerCase() }, { username: queryVal }]
        });

        let emailDispatched = false;
        if (user && user.status === 'Active') {
            const rawToken = crypto.randomBytes(32).toString('hex');
            const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
            user.passwordResetTokenHash = tokenHash;
            user.passwordResetExpires = new Date(Date.now() + 30 * 60 * 1000);
            await user.save();

            // Dispatch via notification/email service if configured
            try {
                const { sendEmail } = require('../services/emailService');
                if (user.email) {
                    const resetUrl = `${process.env.CLIENT_ORIGIN || ''}/login?resetToken=${rawToken}`;
                    const mailRes = await sendEmail({
                        to: user.email,
                        subject: 'Password Reset Request',
                        text: `A password reset was requested for ${user.username}. Use token: ${rawToken} or link: ${resetUrl} (expires in 30 minutes).`
                    });
                    emailDispatched = mailRes.delivered;
                }
            } catch {
                emailDispatched = false;
            }

            await recordAudit({
                req,
                user,
                action: 'PASSWORD_RESET_REQUESTED',
                module: 'auth',
                resourceType: 'User',
                resourceId: user._id,
                summary: `Password reset token generated (email delivered: ${emailDispatched})`
            });
        }

        res.json({
            message: 'If a matching active account exists, password reset instructions have been issued.',
            emailServiceConfigured: emailDispatched
        });
    } catch (err) {
        next(err);
    }
});

// Reset password using valid reset token
router.post('/reset-password', forgotPasswordLimiter, async (req, res, next) => {
    try {
        const { token, newPassword, confirmPassword } = req.body || {};
        if (!token || !newPassword) {
            return res.status(400).json({ message: 'Reset token and new password are required' });
        }
        if (confirmPassword !== undefined && newPassword !== confirmPassword) {
            return res.status(400).json({ message: 'Passwords do not match' });
        }
        const pwdErr = validatePassword(newPassword);
        if (pwdErr) return res.status(400).json({ message: pwdErr });

        const tokenHash = crypto.createHash('sha256').update(String(token).trim()).digest('hex');
        const user = await User.findOne({
            passwordResetTokenHash: tokenHash,
            passwordResetExpires: { $gt: new Date() }
        }).select('+passwordResetTokenHash +passwordResetExpires');

        if (!user) {
            return res.status(400).json({ message: 'Reset token is invalid or has expired' });
        }

        user.password = await bcrypt.hash(newPassword, 12);
        user.passwordResetTokenHash = null;
        user.passwordResetExpires = null;
        user.passwordChangedAt = new Date();
        user.failedLoginAttempts = 0;
        user.lockUntil = null;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();

        await recordAudit({
            req,
            user,
            action: 'PASSWORD_RESET_COMPLETED',
            module: 'auth',
            resourceType: 'User',
            resourceId: user._id,
            summary: 'Password reset via reset token'
        });

        res.json({ message: 'Password has been reset successfully. Please sign in.' });
    } catch (err) {
        next(err);
    }
});

// MFA Readiness status & setup preparation
router.get('/mfa/status', authMiddleware, async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id).select('mfaEnabled mfaMethod');
        res.json({
            mfaEnabled: Boolean(user?.mfaEnabled),
            mfaMethod: user?.mfaMethod || 'none',
            supportedMethods: ['totp', 'email'],
            status: 'ready'
        });
    } catch (err) {
        next(err);
    }
});

router.post('/mfa/configure', authMiddleware, async (req, res, next) => {
    try {
        const { enabled, method = 'totp' } = req.body || {};
        if (!['none', 'totp', 'email'].includes(method)) {
            return res.status(400).json({ message: 'Unsupported MFA method' });
        }
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        user.mfaEnabled = Boolean(enabled);
        user.mfaMethod = enabled ? method : 'none';
        let provisioningKey = null;
        if (enabled && method === 'totp') {
            provisioningKey = crypto.randomBytes(20).toString('hex');
            user.mfaSecretEncrypted = crypto.createHash('sha256').update(provisioningKey).digest('hex');
        } else if (!enabled) {
            user.mfaSecretEncrypted = null;
        }
        await user.save();

        await recordAudit({
            req,
            action: 'MFA_CONFIGURED',
            module: 'auth',
            resourceType: 'User',
            resourceId: user._id,
            summary: `MFA ${user.mfaEnabled ? 'enabled' : 'disabled'} (${user.mfaMethod})`
        });

        res.json({
            mfaEnabled: user.mfaEnabled,
            mfaMethod: user.mfaMethod,
            ...(provisioningKey ? { setupReference: provisioningKey.slice(0, 16) } : {})
        });
    } catch (err) {
        next(err);
    }
});

// Update own profile & notification preferences
router.patch('/me', authMiddleware, async (req, res, next) => {
    try {
        const { fullName, email, notificationPreferences } = req.body || {};
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        if (fullName !== undefined) user.fullName = String(fullName).trim();
        if (email !== undefined) {
            const norm = String(email || '').trim().toLowerCase();
            user.email = norm || undefined;
        }
        if (notificationPreferences && typeof notificationPreferences === 'object') {
            user.notificationPreferences = {
                ...user.notificationPreferences?.toObject?.(),
                ...notificationPreferences
            };
        }
        await user.save();
        res.json(userPublicFields(user));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'Email is already in use' });
        next(err);
    }
});

router.get('/me', authMiddleware, async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id).select('-password');
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.json(userPublicFields(user));
    } catch (err) {
        next(err);
    }
});

module.exports = router;
module.exports._loginRateLimiter = loginRateLimiter;
