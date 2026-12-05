const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-phase3-key-32-chars-min';

const { renderTemplateString } = require('../routes/documents');
const { escapeCsvCell } = require('../routes/reports');
const { createNotification } = require('../services/notificationService');
const Notification = require('../models/Notification');
const User = require('../models/User');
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

test('Phase 3.6: Document template rendering substitutes nested placeholders', () => {
    const html = renderTemplateString('Hello {{employee.fullName}} at {{company.name}}', {
        employee: { fullName: 'Nimali Silva' },
        company: { name: 'Fadna' }
    });
    assert.equal(html, 'Hello Nimali Silva at Fadna');
});

test('Phase 3.7: CSV cell escaping handles commas and quotes', () => {
    assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
    assert.equal(escapeCsvCell('Plain'), 'Plain');
});

test('Phase 3.5: Notification dedupeKey prevents duplicate alerts', async () => {
    const origFindOne = Notification.findOne;
    const origCreate = Notification.create;
    let createCalls = 0;

    Notification.findOne = () => ({ lean: async () => ({ _id: 'existing-notif' }) });
    Notification.create = async () => { createCalls++; return {}; };

    try {
        const res = await createNotification({
            recipientUserId: '507f1f77bcf86cd799439011',
            title: 'Test',
            message: 'Msg',
            dedupeKey: 'dup-1'
        });
        assert.equal(res._id, 'existing-notif');
        assert.equal(createCalls, 0);
    } finally {
        Notification.findOne = origFindOne;
        Notification.create = origCreate;
    }
});

test('Phase 3 HTTP: Cron tick requires secret & employee export enforces HR confidentiality', async () => {
    const tickRes = await injectRequest(app, {
        method: 'POST',
        url: '/api/automation/tick',
        headers: { 'x-cron-secret': 'wrong-secret' }
    });
    assert.equal(tickRes.status, 401);

    const origFindById = User.findById;
    User.findById = () => ({
        select: async () => ({
            _id: '507f1f77bcf86cd799439021',
            username: 'mkt_head',
            role: 'DepartmentHead',
            department: 'Marketing',
            status: 'Active',
            tokenVersion: 0
        })
    });

    try {
        const token = jwt.sign(
            { id: '507f1f77bcf86cd799439021', role: 'DepartmentHead', department: 'Marketing', tokenVersion: 0 },
            process.env.JWT_SECRET
        );
        const exportRes = await injectRequest(app, {
            method: 'GET',
            url: '/api/reports/export?type=employees',
            headers: { authorization: `Bearer ${token}` }
        });
        assert.equal(exportRes.status, 403);
    } finally {
        User.findById = origFindById;
    }
});
