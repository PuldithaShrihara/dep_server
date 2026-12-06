const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-platform-isolation-32chars';

const { validateAndResolvePackageSelection } = require('../utils/moduleRegistry');
const { generatePdfBuffer, generateExcelXmlBuffer } = require('../utils/documentExport');
const { getOrgScopeFilter } = require('../utils/orgScope');
const Organization = require('../models/Organization');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Task = require('../models/Task');
const { createApp } = require('../app');

const app = createApp();

async function injectRequest(targetApp, { method = 'GET', url = '/', headers = {}, body } = {}) {
    const socket = new PassThrough();
    socket.remoteAddress = '127.0.0.1';
    const reqStream = new http.IncomingMessage(socket);
    const rawBody = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : '';
    const lowerHeaders = {};
    for (const [k, v] of Object.entries(headers)) lowerHeaders[k.toLowerCase()] = v;
    if (rawBody && !lowerHeaders['content-length']) {
        lowerHeaders['content-length'] = String(Buffer.byteLength(rawBody));
    }
    reqStream.method = method;
    reqStream.url = url;
    reqStream.originalUrl = url;
    reqStream.headers = lowerHeaders;
    if (rawBody) reqStream.push(rawBody);
    reqStream.push(null);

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
                if (hdrs) for (const [k, v] of Object.entries(hdrs)) this.setHeader(k, v);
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
            json(obj) { this.setHeader('content-type', 'application/json'); return this.end(JSON.stringify(obj)); },
            send(val) {
                if (typeof val === 'object' && val !== null && !Buffer.isBuffer(val)) return this.json(val);
                return this.end(val);
            }
        };
        targetApp(reqStream, res, (err) => {
            if (err) reject(err);
            else resolve({ status: 404, headers: resHeaders, text: '', body: null });
        });
    });
}

test('Part 04: Module dependency resolution & mandatory core enforcement', () => {
    const mkt = validateAndResolvePackageSelection(['marketing'], []);
    assert.equal(mkt.valid, true);
    assert.ok(mkt.resolvedModules.includes('core-administration'));
    assert.ok(mkt.resolvedModules.includes('department-planning'));
    assert.ok(mkt.resolvedModules.includes('task-management'));
    assert.ok(mkt.resolvedModules.includes('marketing'));

    const leave = validateAndResolvePackageSelection(['leave'], []);
    assert.equal(leave.valid, true);
    assert.ok(leave.resolvedModules.includes('employee-management'));

    const invalid = validateAndResolvePackageSelection(['nonexistent-module'], []);
    assert.equal(invalid.valid, false);
});

test('Part 01: PDF and Excel XML binary generators produce valid outputs', () => {
    const pdf = generatePdfBuffer({ title: 'Test Report', html: '<p>Hello World</p>' });
    assert.ok(Buffer.isBuffer(pdf));
    assert.ok(pdf.toString('utf8').startsWith('%PDF-1.4'));
    assert.ok(pdf.toString('utf8').includes('%%EOF'));

    const xls = generateExcelXmlBuffer({ sheetName: 'Employees', headers: ['Name'], rows: [['Nimali']] });
    assert.ok(xls.toString('utf8').includes('Workbook'));
    assert.ok(xls.toString('utf8').includes('Nimali'));
});

test('Part 06: getOrgScopeFilter isolates non-default client organizations strictly', async () => {
    const origFindOne = Organization.findOne;
    Organization.findOne = () => ({
        select: () => ({
            lean: async () => ({ _id: '507f1f77bcf86cd799439001' })
        })
    });

    try {
        const clientFilter = await getOrgScopeFilter({
            user: { organizationId: '507f1f77bcf86cd799439002' }
        });
        assert.deepEqual(clientFilter, { organizationId: '507f1f77bcf86cd799439002' });

        const defaultFilter = await getOrgScopeFilter({
            user: { organizationId: '507f1f77bcf86cd799439001' }
        });
        assert.ok(Array.isArray(defaultFilter.$or));
    } finally {
        Organization.findOne = origFindOne;
    }
});

test('Part 06 HTTP: Client OrgAdmin cannot access Platform Admin APIs or cross-org records', async () => {
    const origUserFindById = User.findById;
    const origEmpFindById = Employee.findById;
    const origTaskFindById = Task.findById;

    const orgAId = '507f1f77bcf86cd7994390a1';
    const orgBId = '507f1f77bcf86cd7994390b2';

    const clientAAdmin = {
        _id: '507f1f77bcf86cd7994390c1',
        username: 'clienta_admin',
        role: 'OrgAdmin',
        organizationId: orgAId,
        department: null,
        status: 'Active',
        isPlatformAdmin: false,
        tokenVersion: 0
    };

    User.findById = () => ({ select: async () => clientAAdmin });
    Employee.findById = () => ({
        populate: () => ({
            populate: async () => ({
                _id: '507f1f77bcf86cd7994390e1',
                organizationId: orgBId,
                fullName: 'Org B Employee'
            })
        })
    });
    Task.findById = async () => ({
        _id: '507f1f77bcf86cd7994390f1',
        organizationId: orgBId,
        title: 'Org B Secret Task'
    });

    try {
        const tokenA = jwt.sign(
            { id: clientAAdmin._id, role: 'OrgAdmin', orgId: orgAId, tv: 0 },
            process.env.JWT_SECRET
        );

        // Client OrgAdmin blocked from Platform Super Admin endpoints (403)
        const platRes = await injectRequest(app, {
            method: 'GET',
            url: '/api/platform/overview',
            headers: { authorization: `Bearer ${tokenA}` }
        });
        assert.equal(platRes.status, 403);

        const provRes = await injectRequest(app, {
            method: 'POST',
            url: '/api/platform/packages/provision',
            headers: { authorization: `Bearer ${tokenA}`, 'content-type': 'application/json' },
            body: { client: { companyName: 'X' }, package: { packageName: 'Y' } }
        });
        assert.equal(provRes.status, 403);

        // Client A OrgAdmin blocked from reading Org B's Employee (403)
        const empRes = await injectRequest(app, {
            method: 'GET',
            url: '/api/employees/507f1f77bcf86cd7994390e1',
            headers: { authorization: `Bearer ${tokenA}` }
        });
        assert.equal(empRes.status, 403);

        // Client A OrgAdmin blocked from updating Org B's Task (403)
        const taskRes = await injectRequest(app, {
            method: 'PATCH',
            url: '/api/tasks/507f1f77bcf86cd7994390f1',
            headers: { authorization: `Bearer ${tokenA}`, 'content-type': 'application/json' },
            body: { status: 'Completed' }
        });
        assert.equal(taskRes.status, 403);
    } finally {
        User.findById = origUserFindById;
        Employee.findById = origEmpFindById;
        Task.findById = origTaskFindById;
    }
});
