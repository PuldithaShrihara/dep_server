const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-phase1-key-32-chars-min';

const { validatePassword } = require('../utils/passwordPolicy');
const {
    isAdminRole,
    isDepartmentHeadRole,
    isViewOnlyRole,
    canEditPlansForDepartment,
    canViewAdminArea,
    canAccessHrConfidential
} = require('../utils/roles');
const { createRateLimiter } = require('../middleware/rateLimit');
const { securityHeaders, centralizedErrorHandler } = require('../middleware/security');
const { validateFileMagicBytes } = require('../middleware/upload');
const { createApp } = require('../app');
const app = createApp();
const User = require('../models/User');
const HrArea = require('../models/HrArea');
const HrTask = require('../models/HrTask');
const HrCompletion = require('../models/HrCompletion');
const { seedDefaultUsers } = require('../utils/seedDefaultUsers');
const { seedHrEntities } = require('../utils/seedHrEntities');

async function injectRequest(targetApp, { method = 'GET', url = '/', headers = {}, body } = {}) {
    const reqStream = new PassThrough();
    const rawBody = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : '';
    const lowerHeaders = {};
    for (const [k, v] of Object.entries(headers)) {
        lowerHeaders[k.toLowerCase()] = v;
    }
    if (rawBody && !lowerHeaders['content-length']) {
        lowerHeaders['content-length'] = String(Buffer.byteLength(rawBody));
    }

    reqStream.method = method;
    reqStream.url = url;
    reqStream.originalUrl = url;
    reqStream.headers = lowerHeaders;
    reqStream.socket = { remoteAddress: '127.0.0.1' };
    reqStream.connection = reqStream.socket;

    if (rawBody) {
        reqStream.end(rawBody);
    } else {
        reqStream.end();
    }

    return new Promise((resolve, reject) => {
        const resHeaders = {};
        let statusCode = 200;
        const chunks = [];
        const res = {
            statusCode: 200,
            headersSent: false,
            locals: {},
            setHeader(k, v) { resHeaders[k.toLowerCase()] = v; },
            getHeader(k) { return resHeaders[k.toLowerCase()]; },
            removeHeader(k) { delete resHeaders[k.toLowerCase()]; },
            header(k, v) { this.setHeader(k, v); return this; },
            status(code) { statusCode = code; this.statusCode = code; return this; },
            writeHead(code, hdrs) {
                statusCode = code;
                this.statusCode = code;
                if (hdrs) {
                    for (const [k, v] of Object.entries(hdrs)) this.setHeader(k, v);
                }
                return this;
            },
            write(chunk) {
                if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
                return true;
            },
            end(chunk) {
                if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
                this.headersSent = true;
                const text = Buffer.concat(chunks).toString('utf8');
                let jsonBody = null;
                try { jsonBody = JSON.parse(text); } catch { /* not json */ }
                resolve({ status: statusCode, headers: resHeaders, text, body: jsonBody });
            },
            json(obj) {
                this.setHeader('content-type', 'application/json');
                return this.end(JSON.stringify(obj));
            },
            send(val) {
                if (typeof val === 'object' && val !== null && !Buffer.isBuffer(val)) {
                    return this.json(val);
                }
                return this.end(val);
            }
        };

        targetApp(reqStream, res, (err) => {
            if (err) reject(err);
            else resolve({ status: 404, headers: resHeaders, text: '', body: null });
        });
    });
}

test('Phase 1.1: Password policy enforces complexity', () => {
    assert.ok(validatePassword('short'));
    assert.ok(validatePassword('alllowercase1!'));
    assert.ok(validatePassword('ALLUPPERCASE1!'));
    assert.ok(validatePassword('NoNumbers!!'));
    assert.ok(validatePassword('NoSpecial123'));
    assert.equal(validatePassword('ValidPass!123'), null);
});

test('Phase 1.5: RBAC helpers enforce least privilege & prevent unassigned global edit', () => {
    assert.equal(isAdminRole('Admin'), true);
    assert.equal(isDepartmentHeadRole('DepartmentHead'), true);
    assert.equal(isViewOnlyRole('User'), true);
    assert.equal(isViewOnlyRole('ReadOnly'), true);

    // Unassigned DepartmentHead must NOT get global edit rights
    const unassignedHead = { role: 'DepartmentHead', department: null, status: 'Active' };
    assert.equal(canEditPlansForDepartment(unassignedHead, 'Marketing'), false);

    // Assigned DepartmentHead can only edit own department
    const marketingHead = { role: 'DepartmentHead', department: 'Marketing', status: 'Active' };
    assert.equal(canEditPlansForDepartment(marketingHead, 'Marketing'), true);
    assert.equal(canEditPlansForDepartment(marketingHead, 'Finance'), false);
    assert.equal(canViewAdminArea(marketingHead), false);
    assert.equal(canAccessHrConfidential(marketingHead), false);

    // Read-only user cannot edit or access HR
    const readOnlyUser = { role: 'User', department: null, status: 'Active' };
    assert.equal(canEditPlansForDepartment(readOnlyUser, 'Marketing'), false);
    assert.equal(canAccessHrConfidential(readOnlyUser), false);

    // HrOfficer can access HR confidential area
    const hrOfficer = { role: 'HrOfficer', department: 'Admin', status: 'Active' };
    assert.equal(canAccessHrConfidential(hrOfficer), true);
    assert.equal(canViewAdminArea(hrOfficer), true);
});

test('Phase 1.1: Rate limiter blocks after max requests', () => {
    const limiter = createRateLimiter({ windowMs: 60000, max: 2 });
    const req = { ip: '1.2.3.4', path: '/login' };

    let nextCalls = 0;
    const makeRes = () => ({
        headers: {},
        statusCode: 200,
        body: null,
        setHeader(k, v) { this.headers[k] = v; },
        status(code) { this.statusCode = code; return this; },
        json(b) { this.body = b; return this; }
    });

    limiter(req, makeRes(), () => { nextCalls++; });
    limiter(req, makeRes(), () => { nextCalls++; });
    const res3 = makeRes();
    limiter(req, res3, () => { nextCalls++; });

    assert.equal(nextCalls, 2);
    assert.equal(res3.statusCode, 429);
    assert.ok(res3.headers['Retry-After']);
});

test('Phase 1.6: Security headers and centralized error handler', () => {
    const headers = {};
    const res = {
        headersSent: false,
        statusCode: 200,
        body: null,
        setHeader(k, v) { headers[k] = v; },
        status(c) { this.statusCode = c; return this; },
        json(b) { this.body = b; return this; }
    };
    let nextCalled = false;
    securityHeaders({}, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(headers['X-Frame-Options'], 'DENY');

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    centralizedErrorHandler(new Error('sensitive db stack'), { method: 'GET', originalUrl: '/api/test' }, res, () => {});
    process.env.NODE_ENV = prevEnv;
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'An unexpected server error occurred');
});

test('Phase 1.7: File upload magic-byte image validation', () => {
    assert.equal(validateFileMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), 'image/jpeg'), true);
    assert.equal(validateFileMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), 'image/png'), true);
    assert.equal(validateFileMagicBytes(Buffer.from('<script>alert(1)</script>'), 'image/png'), false);
});

test('Phase 1.2: seedDefaultUsers never overwrites existing admins', async () => {
    const origCount = User.countDocuments;
    const origFindOne = User.findOne;
    const origCreate = User.create;
    let createCalled = false;

    User.countDocuments = async () => 1;
    User.findOne = () => ({ select: () => ({ lean: async () => ({ _id: '123' }) }) });
    User.create = async () => { createCalled = true; };

    try {
        const summary = await seedDefaultUsers();
        assert.equal(summary.created, 0);
        assert.equal(createCalled, false);
    } finally {
        User.countDocuments = origCount;
        User.findOne = origFindOne;
        User.create = origCreate;
    }
});

test('Phase 1.3: seedHrEntities does not delete historical HrArea, HrTask, or HrCompletion', async () => {
    const origAreaDelete = HrArea.deleteOne;
    const origTaskDeleteMany = HrTask.deleteMany;
    const origCompDeleteMany = HrCompletion.deleteMany;

    let deletedSomething = false;
    HrArea.deleteOne = async () => { deletedSomething = true; };
    HrTask.deleteMany = async () => { deletedSomething = true; };
    HrCompletion.deleteMany = async () => { deletedSomething = true; };

    // Stub DB calls used in seedHrEntities
    const HrMember = require('../models/HrMember');
    const origMemberUpd = HrMember.findOneAndUpdate;
    const origTaskUpdMany = HrTask.updateMany;
    const origAreaUpdOne = HrArea.updateOne;
    const origAreaUpd = HrArea.findOneAndUpdate;
    const origTaskUpd = HrTask.findOneAndUpdate;

    HrMember.findOneAndUpdate = async () => ({});
    HrTask.updateMany = async () => ({ modifiedCount: 0 });
    HrArea.updateOne = async () => ({ modifiedCount: 0 });
    HrArea.findOneAndUpdate = async () => ({ _id: 'area1' });
    HrTask.findOneAndUpdate = async () => ({});

    try {
        await seedHrEntities();
        assert.equal(deletedSomething, false);
    } finally {
        HrArea.deleteOne = origAreaDelete;
        HrTask.deleteMany = origTaskDeleteMany;
        HrCompletion.deleteMany = origCompDeleteMany;
        HrMember.findOneAndUpdate = origMemberUpd;
        HrTask.updateMany = origTaskUpdMany;
        HrArea.updateOne = origAreaUpdOne;
        HrArea.findOneAndUpdate = origAreaUpd;
        HrTask.findOneAndUpdate = origTaskUpd;
    }
});

test('Phase 1 HTTP security: health, ready, auth, HR confidentiality, tokenVersion revocation', async () => {
    const origFindById = User.findById;
    const origFindOne = User.findOne;

    const mockUsers = {
        user1: {
            _id: '507f1f77bcf86cd799439011',
            username: 'readonly1',
            role: 'User',
            department: null,
            status: 'Active',
            tokenVersion: 0
        },
        mktHead: {
            _id: '507f1f77bcf86cd799439012',
            username: 'mkthead',
            role: 'DepartmentHead',
            department: 'Marketing',
            status: 'Active',
            tokenVersion: 2
        }
    };

    User.findById = (id) => ({
        select: async () => Object.values(mockUsers).find((u) => u._id === String(id)) || null
    });
    User.findOne = async () => null;

    try {
        // Health & Ready
        const healthRes = await injectRequest(app, { method: 'GET', url: '/api/health' });
        assert.equal(healthRes.status, 200);

        const readyRes = await injectRequest(app, { method: 'GET', url: '/api/ready' });
        assert.equal(readyRes.status, 503);

        // Unauthenticated resigned-employees -> 401
        const unauthRes = await injectRequest(app, { method: 'GET', url: '/api/resigned-employees/entries?month=1&year=2026' });
        assert.equal(unauthRes.status, 401);

        // Generic login error for unknown user
        const loginRes = await injectRequest(app, {
            method: 'POST',
            url: '/api/auth/login',
            headers: { 'content-type': 'application/json' },
            body: { username: 'nonexistent', password: 'WrongPassword1!' }
        });
        assert.equal(loginRes.status, 401);
        assert.equal(loginRes.body.message, 'Invalid username or password');

        // Read-only User blocked from resigned employees (403) and product creation (403)
        const userToken = jwt.sign(
            { id: mockUsers.user1._id, role: 'User', department: null, tokenVersion: 0 },
            process.env.JWT_SECRET
        );
        const resignedReadOnly = await injectRequest(app, {
            method: 'GET',
            url: '/api/resigned-employees/entries?month=1&year=2026',
            headers: { authorization: `Bearer ${userToken}` }
        });
        assert.equal(resignedReadOnly.status, 403);

        const productReadOnly = await injectRequest(app, {
            method: 'POST',
            url: '/api/products',
            headers: { authorization: `Bearer ${userToken}`, 'content-type': 'application/json' },
            body: { name: 'Test' }
        });
        assert.equal(productReadOnly.status, 403);

        // Marketing DepartmentHead blocked from HR resigned employees (403)
        const mktToken = jwt.sign(
            { id: mockUsers.mktHead._id, role: 'DepartmentHead', department: 'Marketing', tokenVersion: 2 },
            process.env.JWT_SECRET
        );
        const resignedMkt = await injectRequest(app, {
            method: 'GET',
            url: '/api/resigned-employees/entries?month=1&year=2026',
            headers: { authorization: `Bearer ${mktToken}` }
        });
        assert.equal(resignedMkt.status, 403);

        // Revoked tokenVersion (tokenVersion: 1 vs current 2) -> 401
        const staleToken = jwt.sign(
            { id: mockUsers.mktHead._id, role: 'DepartmentHead', department: 'Marketing', tokenVersion: 1 },
            process.env.JWT_SECRET
        );
        const meStale = await injectRequest(app, {
            method: 'GET',
            url: '/api/auth/me',
            headers: { authorization: `Bearer ${staleToken}` }
        });
        assert.equal(meStale.status, 401);
    } finally {
        User.findById = origFindById;
        User.findOne = origFindOne;
    }
});
