const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-phase45-key-32-chars-min';

const { calculateLeaveDays } = require('../routes/leave');
const { computeAttendanceMetrics } = require('../routes/attendance');
const User = require('../models/User');
const OffboardingRecord = require('../models/OffboardingRecord');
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

test('Phase 5.5: Leave duration calculation handles full, half-day, and invalid ranges', () => {
    assert.equal(calculateLeaveDays('2026-05-01', '2026-05-03', false), 3);
    assert.equal(calculateLeaveDays('2026-05-01', '2026-05-01', true), 0.5);
    assert.equal(calculateLeaveDays('2026-05-05', '2026-05-01', false), null);
});

test('Phase 5.6: Attendance metrics calculate working hours, late minutes, and overtime', () => {
    const onTimeWithOt = computeAttendanceMetrics('08:30', '18:00', '08:30', '17:00', 15);
    assert.equal(onTimeWithOt.status, 'Present');
    assert.equal(onTimeWithOt.lateMinutes, 0);
    assert.equal(onTimeWithOt.workingHours, 9.5);
    assert.equal(onTimeWithOt.overtimeHours, 1);

    const late = computeAttendanceMetrics('09:00', '16:30', '08:30', '17:00', 15);
    assert.equal(late.status, 'Late');
    assert.equal(late.lateMinutes, 30);
    assert.equal(late.earlyDepartureMinutes, 30);
});

test('Phase 4 & 5 HTTP: Module boundaries, HR confidentiality, and non-destructive offboarding', async () => {
    const origFindById = User.findById;
    const origUserUpdateOne = User.updateOne;
    const origOffboardingCreate = OffboardingRecord.create;

    let userDeactivated = false;
    User.updateOne = async (_f, update) => {
        if (update?.$set?.status === 'Inactive') userDeactivated = true;
        return { modifiedCount: 1 };
    };
    OffboardingRecord.create = async (doc) => ({ _id: 'off-1', ...doc });

    const mockUsers = {
        emp: {
            _id: '507f1f77bcf86cd799439031',
            username: 'emp1',
            role: 'Employee',
            department: 'Marketing',
            status: 'Active',
            tokenVersion: 0
        },
        hr: {
            _id: '507f1f77bcf86cd799439032',
            username: 'hr1',
            role: 'HrOfficer',
            department: 'Admin',
            status: 'Active',
            tokenVersion: 0
        },
        finHead: {
            _id: '507f1f77bcf86cd799439033',
            username: 'finhead',
            role: 'DepartmentHead',
            department: 'Finance',
            status: 'Active',
            tokenVersion: 0
        }
    };

    User.findById = (id) => ({
        select: async () => Object.values(mockUsers).find((u) => u._id === String(id)) || null
    });

    try {
        const empToken = jwt.sign({ id: mockUsers.emp._id, role: 'Employee', tokenVersion: 0 }, process.env.JWT_SECRET);
        const hrToken = jwt.sign({ id: mockUsers.hr._id, role: 'HrOfficer', tokenVersion: 0 }, process.env.JWT_SECRET);
        const finToken = jwt.sign({ id: mockUsers.finHead._id, role: 'DepartmentHead', department: 'Finance', tokenVersion: 0 }, process.env.JWT_SECRET);

        // Employee blocked from HRMS dashboard & leave approval & awards
        assert.equal((await injectRequest(app, { method: 'GET', url: '/api/hrms/dashboard', headers: { authorization: `Bearer ${empToken}` } })).status, 403);
        assert.equal((await injectRequest(app, {
            method: 'PATCH',
            url: '/api/leave/requests/507f1f77bcf86cd799439099/decision',
            headers: { authorization: `Bearer ${empToken}`, 'content-type': 'application/json' },
            body: { decision: 'Approved' }
        })).status, 403);
        assert.equal((await injectRequest(app, {
            method: 'POST',
            url: '/api/awards',
            headers: { authorization: `Bearer ${empToken}`, 'content-type': 'application/json' },
            body: { employeeId: '507f1f77bcf86cd799439099', category: 'Best Employee', title: 'Q1' }
        })).status, 403);

        // Finance head blocked from Marketing & R&D mutations
        assert.equal((await injectRequest(app, {
            method: 'POST',
            url: '/api/marketing/clients',
            headers: { authorization: `Bearer ${finToken}`, 'content-type': 'application/json' },
            body: { companyName: 'Acme' }
        })).status, 403);
        assert.equal((await injectRequest(app, {
            method: 'POST',
            url: '/api/rnd/projects',
            headers: { authorization: `Bearer ${finToken}`, 'content-type': 'application/json' },
            body: { title: 'Formula X' }
        })).status, 403);

        // Creating offboarding record does NOT immediately deactivate user account
        const offRes = await injectRequest(app, {
            method: 'POST',
            url: '/api/offboarding',
            headers: { authorization: `Bearer ${hrToken}`, 'content-type': 'application/json' },
            body: {
                employeeId: '507f1f77bcf86cd799439099',
                resignationDate: '2026-12-05',
                finalWorkingDate: '2027-01-05',
                reason: 'Relocation'
            }
        });
        assert.equal(offRes.status, 201);
        assert.equal(userDeactivated, false);
    } finally {
        User.findById = origFindById;
        User.updateOne = origUserUpdateOne;
        OffboardingRecord.create = origOffboardingCreate;
    }
});
