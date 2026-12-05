const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-phase2-key-32-chars-min';

const { parseSriLankanNic } = require('../utils/nicParser');
const { requireModule } = require('../middleware/moduleGuard');
const Organization = require('../models/Organization');
const User = require('../models/User');
const Employee = require('../models/Employee');
const FileAsset = require('../models/FileAsset');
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

test('Phase 2.3: Sri Lankan NIC parser handles old & new formats', () => {
    const oldMale = parseSriLankanNic('921234567v');
    assert.equal(oldMale.valid, true);
    assert.equal(oldMale.format, 'old');
    assert.equal(oldMale.gender, 'Male');
    assert.equal(oldMale.year, 1992);
    assert.equal(oldMale.dob, '1992-05-02');

    const newFemale = parseSriLankanNic('199562301234');
    assert.equal(newFemale.valid, true);
    assert.equal(newFemale.format, 'new');
    assert.equal(newFemale.gender, 'Female');
    assert.equal(newFemale.year, 1995);

    const invalid = parseSriLankanNic('INVALID123');
    assert.equal(invalid.valid, false);
});

test('Phase 2.5: Module guard blocks disabled modules', async () => {
    const origFindOne = Organization.findOne;
    Organization.findOne = () => ({
        select: () => ({
            lean: async () => ({ enabledModules: ['department_planning'] })
        })
    });

    try {
        const guardBlocked = requireModule('recruitment');
        let status = 200;
        let nextCalled = false;
        await guardBlocked(
            { user: {} },
            { status(c) { status = c; return this; }, json() {} },
            () => { nextCalled = true; }
        );
        assert.equal(status, 403);
        assert.equal(nextCalled, false);

        const guardAllowed = requireModule('department_planning');
        await guardAllowed(
            { user: {} },
            { status() { return this; }, json() {} },
            () => { nextCalled = true; }
        );
        assert.equal(nextCalled, true);
    } finally {
        Organization.findOne = origFindOne;
    }
});

test('Phase 2 HTTP: Employee confidentiality & confidential file download guard', async () => {
    const origFindById = User.findById;
    const origEmpFindById = Employee.findById;
    const origFileFindById = FileAsset.findById;

    const mktUser = {
        _id: '507f1f77bcf86cd799439021',
        username: 'mkt_head',
        role: 'DepartmentHead',
        department: 'Marketing',
        status: 'Active',
        tokenVersion: 0
    };

    User.findById = () => ({ select: async () => mktUser });
    Employee.findById = () => ({
        populate: () => ({
            populate: async () => ({
                _id: '507f1f77bcf86cd799439099',
                fullName: 'Kasun Perera',
                department: 'Marketing',
                nic: '921234567V',
                dob: '1992-05-02',
                address: 'Secret Address',
                resignationDetails: { reason: 'Personal' }
            })
        })
    });
    FileAsset.findById = () => ({
        lean: async () => ({
            _id: '507f1f77bcf86cd799439088',
            visibility: 'hr_confidential',
            employeeId: '507f1f77bcf86cd799439099',
            relativePath: 'private/doc.pdf',
            isArchived: false
        })
    });

    try {
        const token = jwt.sign(
            { id: mktUser._id, role: mktUser.role, department: mktUser.department, tokenVersion: 0 },
            process.env.JWT_SECRET
        );

        // Non-HR viewer gets employee record WITHOUT confidential NIC/dob/address/resignationDetails
        const empRes = await injectRequest(app, {
            method: 'GET',
            url: '/api/employees/507f1f77bcf86cd799439099',
            headers: { authorization: `Bearer ${token}` }
        });
        assert.equal(empRes.status, 200);
        assert.equal(empRes.body.fullName, 'Kasun Perera');
        assert.equal(empRes.body.nic, undefined);
        assert.equal(empRes.body.address, undefined);

        // Non-HR viewer blocked from downloading hr_confidential file
        const fileRes = await injectRequest(app, {
            method: 'GET',
            url: '/api/files/507f1f77bcf86cd799439088/download',
            headers: { authorization: `Bearer ${token}` }
        });
        assert.equal(fileRes.status, 403);
    } finally {
        User.findById = origFindById;
        Employee.findById = origEmpFindById;
        FileAsset.findById = origFileFindById;
    }
});
