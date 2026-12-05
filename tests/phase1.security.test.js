process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-super-secret-key-at-least-32-chars-long-12345';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const { injectRequest } = require('./httpTestHelper');
const { createApp } = require('../app');
const User = require('../models/User');
const Department = require('../models/Department');
const Plan = require('../models/Plan');
const Product = require('../models/Product');
const HrArea = require('../models/HrArea');
const HrTask = require('../models/HrTask');
const HrCompletion = require('../models/HrCompletion');
const HrMember = require('../models/HrMember');
const NewEmployeeEntry = require('../models/NewEmployeeEntry');
const ResignedEmployeeEntry = require('../models/ResignedEmployeeEntry');
const AuditLog = require('../models/AuditLog');
const { seedDefaultUsers } = require('../utils/seedDefaultUsers');
const { seedHrEntities } = require('../utils/seedHrEntities');
const { validateFileMagicBytes, resolveSafeStoragePath } = require('../middleware/upload');
const { escapeRegex, sanitizeObject, isValidDateInput } = require('../middleware/security');
const { validatePassword } = require('../utils/passwordPolicy');
const { canEditPlansForDepartment, canAccessHrArea, isSystemAdmin } = require('../utils/roles');
const { calculatePlanStats } = require('../utils/planProgress');
const { _loginRateLimiter } = require('../routes/auth');

describe('Phase 1 — Security & Stabilization Unit & HTTP Integration Tests', () => {
    let app;
    const origMethods = {};

    const usersById = new Map();
    const departmentsById = new Map();
    const plansById = new Map();
    const productsById = new Map();
    const newEmpEntries = new Map();

    const makeId = () => new mongoose.Types.ObjectId();

    const adminId = makeId();
    const readOnlyId = makeId();
    const unassignedDeptHeadId = makeId();
    const marketingHeadId = makeId();
    const hrOfficerId = makeId();

    const mktDeptId = makeId();
    const finDeptId = makeId();
    const finPlanId = makeId();
    const finProductId = makeId();

    function signFor(u) {
        return jwt.sign(
            { id: u._id, role: u.role, department: u.department, tv: u.tokenVersion || 0 },
            process.env.JWT_SECRET,
            { expiresIn: '1h' }
        );
    }

    before(async () => {
        const pwdHash = await bcrypt.hash('StrongPass@2026!', 8);

        usersById.set(String(adminId), {
            _id: adminId, username: 'sadmin', role: 'Admin', department: null, status: 'Active',
            password: pwdHash, tokenVersion: 0, failedLoginAttempts: 0, lockUntil: null,
            isLocked() { return Boolean(this.lockUntil && this.lockUntil.getTime() > Date.now()); },
            async save() { return this; }
        });
        usersById.set(String(readOnlyId), {
            _id: readOnlyId, username: 'viewer1', role: 'User', department: null, status: 'Active',
            password: pwdHash, tokenVersion: 0, failedLoginAttempts: 0, lockUntil: null,
            isLocked() { return false; },
            async save() { return this; }
        });
        usersById.set(String(unassignedDeptHeadId), {
            _id: unassignedDeptHeadId, username: 'orphanhead', role: 'DepartmentHead', department: null, status: 'Active',
            password: pwdHash, tokenVersion: 0, failedLoginAttempts: 0, lockUntil: null,
            isLocked() { return false; },
            async save() { return this; }
        });
        usersById.set(String(marketingHeadId), {
            _id: marketingHeadId, username: 'mkthead', role: 'DepartmentHead', department: 'Marketing', status: 'Active',
            password: pwdHash, tokenVersion: 0, failedLoginAttempts: 0, lockUntil: null,
            isLocked() { return false; },
            async save() { return this; }
        });
        usersById.set(String(hrOfficerId), {
            _id: hrOfficerId, username: 'hrofficer', role: 'HrOfficer', department: 'Admin', status: 'Active',
            password: pwdHash, tokenVersion: 0, failedLoginAttempts: 0, lockUntil: null,
            isLocked() { return false; },
            async save() { return this; }
        });

        departmentsById.set(String(mktDeptId), { _id: mktDeptId, name: 'Marketing' });
        departmentsById.set(String(finDeptId), { _id: finDeptId, name: 'Finance' });
        plansById.set(String(finPlanId), { _id: finPlanId, department: finDeptId, title: 'Finance Plan', month: 'January', year: 2026 });
        productsById.set(String(finProductId), { _id: finProductId, name: 'FinProduct', departmentId: finDeptId });

        origMethods.UserFindById = User.findById;
        origMethods.UserFindOne = User.findOne;
        origMethods.UserFindByIdAndUpdate = User.findByIdAndUpdate;
        origMethods.DeptFindById = Department.findById;
        origMethods.PlanFindById = Plan.findById;
        origMethods.ProductFindById = Product.findById;
        origMethods.AuditCreate = AuditLog.create;
        origMethods.ResignedFind = ResignedEmployeeEntry.find;
        origMethods.NewEmpDeleteMany = NewEmployeeEntry.deleteMany;
        origMethods.NewEmpFindOneAndUpdate = NewEmployeeEntry.findOneAndUpdate;
        origMethods.NewEmpCreate = NewEmployeeEntry.create;
        origMethods.NewEmpFind = NewEmployeeEntry.find;

        AuditLog.create = async () => ({ _id: makeId() });

        User.findById = (id) => {
            const doc = usersById.get(String(id)) || null;
            const chain = {
                select() { return chain; },
                populate() { return Promise.resolve(doc); },
                then(resolve) { return Promise.resolve(doc).then(resolve); }
            };
            return chain;
        };

        User.findOne = (query) => {
            let found = null;
            for (const u of usersById.values()) {
                if (query.username && u.username === query.username) found = u;
            }
            const chain = {
                select() { return chain; },
                lean() { return Promise.resolve(found); },
                then(resolve) { return Promise.resolve(found).then(resolve); }
            };
            return chain;
        };

        User.findByIdAndUpdate = async (id, update) => {
            const u = usersById.get(String(id));
            if (!u) return null;
            if (update?.$inc?.tokenVersion) u.tokenVersion = (u.tokenVersion || 0) + update.$inc.tokenVersion;
            return u;
        };

        Department.findById = (id) => ({
            lean: async () => departmentsById.get(String(id)) || null,
            then: (res) => Promise.resolve(departmentsById.get(String(id)) || null).then(res)
        });

        Plan.findById = (id) => ({
            lean: async () => plansById.get(String(id)) || null,
            populate() { return this; },
            then: (res) => Promise.resolve(plansById.get(String(id)) || null).then(res)
        });

        Product.findById = (id) => ({
            lean: async () => productsById.get(String(id)) || null,
            then: (res) => Promise.resolve(productsById.get(String(id)) || null).then(res)
        });

        ResignedEmployeeEntry.find = () => ({
            sort: () => ({ lean: async () => [] })
        });

        app = createApp();
    });

    after(() => {
        User.findById = origMethods.UserFindById;
        User.findOne = origMethods.UserFindOne;
        User.findByIdAndUpdate = origMethods.UserFindByIdAndUpdate;
        Department.findById = origMethods.DeptFindById;
        Plan.findById = origMethods.PlanFindById;
        Product.findById = origMethods.ProductFindById;
        AuditLog.create = origMethods.AuditCreate;
        ResignedEmployeeEntry.find = origMethods.ResignedFind;
        NewEmployeeEntry.deleteMany = origMethods.NewEmpDeleteMany;
        NewEmployeeEntry.findOneAndUpdate = origMethods.NewEmpFindOneAndUpdate;
        NewEmployeeEntry.create = origMethods.NewEmpCreate;
        NewEmployeeEntry.find = origMethods.NewEmpFind;
    });

    beforeEach(() => {
        _loginRateLimiter._resetStore();
        const admin = usersById.get(String(adminId));
        admin.failedLoginAttempts = 0;
        admin.lockUntil = null;
        admin.tokenVersion = 0;
    });

    it('1.1 Security headers & health endpoint work properly', async () => {
        const res = await injectRequest(app, { method: 'GET', url: '/api/health' });
        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'ok');
        assert.equal(res.headers['x-content-type-options'], 'nosniff');
        assert.equal(res.headers['x-frame-options'], 'DENY');
        assert.equal(res.headers['x-powered-by'], undefined);
    });

    it('1.2 Login returns generic 401 error for unknown username & wrong password (no enumeration)', async () => {
        const resUnknown = await injectRequest(app, {
            method: 'POST', url: '/api/auth/login',
            body: { username: 'doesnotexist', password: 'WrongPassword1!' }
        });
        const resWrongPwd = await injectRequest(app, {
            method: 'POST', url: '/api/auth/login',
            body: { username: 'sadmin', password: 'WrongPassword1!' }
        });
        assert.equal(resUnknown.status, 401);
        assert.equal(resWrongPwd.status, 401);
        assert.equal(resUnknown.body.message, resWrongPwd.body.message);
    });

    it('1.3 Brute-force protection locks account after 5 consecutive failed logins', async () => {
        for (let i = 0; i < 5; i++) {
            const r = await injectRequest(app, {
                method: 'POST', url: '/api/auth/login',
                body: { username: 'sadmin', password: 'WrongPassword1!' }
            });
            assert.equal(r.status, 401);
        }
        const locked = await injectRequest(app, {
            method: 'POST', url: '/api/auth/login',
            body: { username: 'sadmin', password: 'StrongPass@2026!' }
        });
        assert.equal(locked.status, 423);
    });

    it('1.4 Logout increments tokenVersion and immediately revokes old JWT', async () => {
        const admin = usersById.get(String(adminId));
        const token = signFor(admin);

        const meBefore = await injectRequest(app, {
            method: 'GET', url: '/api/auth/me',
            headers: { Authorization: `Bearer ${token}` }
        });
        assert.equal(meBefore.status, 200);

        const logoutRes = await injectRequest(app, {
            method: 'POST', url: '/api/auth/logout',
            headers: { Authorization: `Bearer ${token}` }
        });
        assert.equal(logoutRes.status, 200);

        const meAfter = await injectRequest(app, {
            method: 'GET', url: '/api/auth/me',
            headers: { Authorization: `Bearer ${token}` }
        });
        assert.equal(meAfter.status, 401);
    });

    it('1.5 Read-only user is blocked from Resigned Employees, Users, Products, and Plans mutations', async () => {
        const viewerToken = signFor(usersById.get(String(readOnlyId)));

        const r1 = await injectRequest(app, {
            method: 'GET', url: '/api/resigned-employees/entries?month=1&year=2026',
            headers: { Authorization: `Bearer ${viewerToken}` }
        });
        assert.equal(r1.status, 403);

        const r2 = await injectRequest(app, {
            method: 'GET', url: '/api/users',
            headers: { Authorization: `Bearer ${viewerToken}` }
        });
        assert.equal(r2.status, 403);

        const r3 = await injectRequest(app, {
            method: 'PUT', url: `/api/plans/${finPlanId}`,
            headers: { Authorization: `Bearer ${viewerToken}` },
            body: { title: 'Tampered' }
        });
        assert.equal(r3.status, 403);

        const r4 = await injectRequest(app, {
            method: 'PUT', url: `/api/products/${finProductId}/metrics`,
            headers: { Authorization: `Bearer ${viewerToken}` },
            body: { month: 'January', year: 2026, monthlyTarget: 100 }
        });
        assert.equal(r4.status, 403);
    });

    it('1.6 Unassigned DepartmentHead (department=null) CANNOT edit plans globally', async () => {
        const orphan = usersById.get(String(unassignedDeptHeadId));
        assert.equal(canEditPlansForDepartment(orphan, 'Finance'), false);

        const token = signFor(orphan);
        const res = await injectRequest(app, {
            method: 'PUT', url: `/api/plans/${finPlanId}`,
            headers: { Authorization: `Bearer ${token}` },
            body: { title: 'Unauthorized Global Edit' }
        });
        assert.equal(res.status, 403);
    });

    it('1.7 Marketing Head CANNOT edit Finance plans, Finance product metrics, or access Resigned Employees', async () => {
        const mktToken = signFor(usersById.get(String(marketingHeadId)));

        const resPlan = await injectRequest(app, {
            method: 'PUT', url: `/api/plans/${finPlanId}`,
            headers: { Authorization: `Bearer ${mktToken}` },
            body: { title: 'Cross-department hijack' }
        });
        assert.equal(resPlan.status, 403);

        const resMetrics = await injectRequest(app, {
            method: 'PUT', url: `/api/products/${finProductId}/metrics`,
            headers: { Authorization: `Bearer ${mktToken}` },
            body: { month: 'January', year: 2026, monthlyTarget: 999 }
        });
        assert.equal(resMetrics.status, 403);

        const resResigned = await injectRequest(app, {
            method: 'GET', url: '/api/resigned-employees/entries?month=1&year=2026',
            headers: { Authorization: `Bearer ${mktToken}` }
        });
        assert.equal(resResigned.status, 403);
    });

    it('1.8 HR Officer CAN access HR confidentiality routes but CANNOT access System Admin user management', async () => {
        const hrUser = usersById.get(String(hrOfficerId));
        assert.equal(canAccessHrArea(hrUser), true);
        assert.equal(isSystemAdmin(hrUser), false);

        const hrToken = signFor(hrUser);
        const resResigned = await injectRequest(app, {
            method: 'GET', url: '/api/resigned-employees/entries?month=1&year=2026',
            headers: { Authorization: `Bearer ${hrToken}` }
        });
        assert.equal(resResigned.status, 200);

        const resUsers = await injectRequest(app, {
            method: 'GET', url: '/api/users',
            headers: { Authorization: `Bearer ${hrToken}` }
        });
        assert.equal(resUsers.status, 403);
    });

    it('1.9 Default account seeder NEVER overwrites existing user passwords or roles', async () => {
        const admin = usersById.get(String(adminId));
        const originalHash = admin.password;
        const origCount = User.countDocuments;
        User.countDocuments = async () => 1;

        process.env.BOOTSTRAP_ADMIN_USERNAME = 'sadmin';
        process.env.BOOTSTRAP_ADMIN_PASSWORD = 'DifferentPassword@999!';
        const summary = await seedDefaultUsers();

        delete process.env.BOOTSTRAP_ADMIN_USERNAME;
        delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
        User.countDocuments = origCount;

        assert.equal(summary.created, 0);
        assert.equal(admin.password, originalHash);
    });

    it('1.10 HR startup seeder NEVER deletes custom HR areas, tasks, or historical completions', async () => {
        let deleteCalled = false;
        const origAreaDelete = HrArea.deleteOne;
        const origTaskDelete = HrTask.deleteMany;
        const origCompDelete = HrCompletion.deleteMany;
        const origMemberUpdate = HrMember.updateOne;
        const origMemberFindUpd = HrMember.findOneAndUpdate;
        const origAreaFindOne = HrArea.findOne;
        const origAreaFindUpd = HrArea.findOneAndUpdate;
        const origAreaUpdOne = HrArea.updateOne;
        const origAreaCreate = HrArea.create;
        const origTaskFindOne = HrTask.findOne;
        const origTaskFindUpd = HrTask.findOneAndUpdate;
        const origTaskUpdMany = HrTask.updateMany;
        const origTaskCreate = HrTask.create;

        HrArea.deleteOne = async () => { deleteCalled = true; };
        HrTask.deleteMany = async () => { deleteCalled = true; };
        HrCompletion.deleteMany = async () => { deleteCalled = true; };
        HrMember.updateOne = async () => ({ upsertedCount: 0 });
        HrMember.findOneAndUpdate = async () => ({ _id: makeId() });
        HrArea.findOne = async () => ({ _id: makeId() });
        HrArea.findOneAndUpdate = async () => ({ _id: makeId() });
        HrArea.updateOne = async () => ({ modifiedCount: 0 });
        HrArea.create = async () => ({ _id: makeId() });
        HrTask.findOne = () => ({ lean: async () => ({ _id: makeId() }) });
        HrTask.findOneAndUpdate = async () => ({ _id: makeId() });
        HrTask.updateMany = async () => ({ modifiedCount: 0 });
        HrTask.create = async () => ({ _id: makeId() });

        try {
            const result = await seedHrEntities();
            assert.equal(result.seeded, true);
            assert.equal(deleteCalled, false);
        } finally {
            HrArea.deleteOne = origAreaDelete;
            HrTask.deleteMany = origTaskDelete;
            HrCompletion.deleteMany = origCompDelete;
            HrMember.updateOne = origMemberUpdate;
            HrMember.findOneAndUpdate = origMemberFindUpd;
            HrArea.findOne = origAreaFindOne;
            HrArea.findOneAndUpdate = origAreaFindUpd;
            HrArea.updateOne = origAreaUpdOne;
            HrArea.create = origAreaCreate;
            HrTask.findOne = origTaskFindOne;
            HrTask.findOneAndUpdate = origTaskFindUpd;
            HrTask.updateMany = origTaskUpdMany;
            HrTask.create = origTaskCreate;
        }
    });

    it('1.11 New Employee sheet /save NEVER calls deleteMany and rejects duplicate NICs', async () => {
        let deleteManyCalled = false;
        NewEmployeeEntry.deleteMany = async () => {
            deleteManyCalled = true;
            throw new Error('deleteMany must never be called');
        };
        NewEmployeeEntry.findOneAndUpdate = async () => null;
        NewEmployeeEntry.create = async (doc) => {
            const saved = { ...doc, _id: makeId() };
            newEmpEntries.set(String(saved._id), saved);
            return saved;
        };
        NewEmployeeEntry.find = () => ({
            sort: () => ({ lean: async () => Array.from(newEmpEntries.values()) })
        });

        const hrToken = signFor(usersById.get(String(hrOfficerId)));

        const dupRes = await injectRequest(app, {
            method: 'POST', url: '/api/new-employees/save',
            headers: { Authorization: `Bearer ${hrToken}` },
            body: {
                month: 5,
                year: 2026,
                entries: [
                    { fullName: 'Alice', nic: '199512345678' },
                    { fullName: 'Bob', nic: '199512345678' }
                ]
            }
        });
        assert.equal(dupRes.status, 409);
        assert.equal(deleteManyCalled, false);

        const okRes = await injectRequest(app, {
            method: 'POST', url: '/api/new-employees/save',
            headers: { Authorization: `Bearer ${hrToken}` },
            body: {
                month: 5,
                year: 2026,
                entries: [{ fullName: 'Alice Silva', nic: '199512345678', dob: '1995-05-02' }]
            }
        });
        assert.equal(okRes.status, 200);
        assert.equal(deleteManyCalled, false);
        assert.equal(okRes.body.entries.length, 1);
    });

    it('1.12 File upload security validates magic bytes and blocks path traversal', () => {
        const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
        const fakePng = Buffer.from('<script>alert(1)</script>');
        const pdfHeader = Buffer.from('%PDF-1.7 test content');

        assert.equal(validateFileMagicBytes(pngHeader, 'image/png'), true);
        assert.equal(validateFileMagicBytes(fakePng, 'image/png'), false);
        assert.equal(validateFileMagicBytes(pdfHeader, 'application/pdf'), true);
        assert.equal(validateFileMagicBytes(fakePng, 'application/pdf'), false);

        const safe = resolveSafeStoragePath('../../etc', '../../passwd.png');
        assert.ok(safe.relativePath.endsWith('/passwd.png'));
        assert.ok(!safe.relativePath.includes('..'));
    });

    it('1.13 Input validation, ReDoS regex escape, NoSQL injection sanitizer & password policy', () => {
        assert.equal(escapeRegex('a+b*(c)?$'), 'a\\+b\\*\\(c\\)\\?\\$');
        const cleaned = sanitizeObject({ username: 'bob', $gt: '', nested: { $ne: null, ok: 1 } });
        assert.deepEqual(cleaned, { username: 'bob', nested: { ok: 1 } });
        assert.equal(isValidDateInput('2026-02-28'), true);
        assert.equal(isValidDateInput('2026-02-31'), false);
        assert.ok(validatePassword('weak') !== null);
        assert.equal(validatePassword('Strong@2026!'), null);
    });

    it('1.14 Standardized plan progress calculation works accurately across R&D, Marketing, and Generic plans', () => {
        const rdStats = calculatePlanStats({
            rdMainTasks: [
                { title: 'Formula A', subtasks: [{ title: 'Lab', status: 'completed', isDone: true }, { title: 'QA', status: 'planning', isDone: false }] }
            ]
        }, 'R&D');
        assert.equal(rdStats.percentage, 50);
        assert.equal(rdStats.completed, 1);
        assert.equal(rdStats.total, 2);

        const mktStats = calculatePlanStats({
            tasks: [
                { product: 'Herbal Tea', status: 'completed', done: true },
                { product: 'Green Tea', status: 'in progress', done: false }
            ]
        }, 'Marketing');
        assert.equal(mktStats.percentage, 50);
    });
});
