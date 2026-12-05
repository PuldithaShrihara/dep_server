const http = require('node:http');
const { EventEmitter } = require('node:events');

/**
 * Zero-socket in-process Express request injector (Node 24 safe).
 * Works cleanly inside restricted sandboxes where loopback TCP ports are disallowed.
 */
function injectRequest(app, { method = 'GET', url = '/', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
        const fakeSocket = new EventEmitter();
        fakeSocket.remoteAddress = '127.0.0.1';
        fakeSocket.encrypted = false;
        fakeSocket.writable = true;
        fakeSocket.readable = true;
        fakeSocket.destroyed = false;
        fakeSocket.destroy = () => { fakeSocket.destroyed = true; };
        fakeSocket.end = () => {};
        fakeSocket.write = () => true;
        fakeSocket.setTimeout = () => fakeSocket;
        fakeSocket.setNoDelay = () => fakeSocket;
        fakeSocket.setKeepAlive = () => fakeSocket;
        fakeSocket.pause = () => fakeSocket;
        fakeSocket.resume = () => fakeSocket;

        const req = new http.IncomingMessage(fakeSocket);
        const rawBody = body !== undefined
            ? (Buffer.isBuffer(body) ? body : (typeof body === 'string' ? body : JSON.stringify(body)))
            : null;

        const lowerHeaders = {};
        for (const [k, v] of Object.entries(headers)) {
            lowerHeaders[k.toLowerCase()] = v;
        }
        if (rawBody !== null && !lowerHeaders['content-type'] && typeof body === 'object' && !Buffer.isBuffer(body)) {
            lowerHeaders['content-type'] = 'application/json';
        }
        if (rawBody !== null && !lowerHeaders['content-length']) {
            lowerHeaders['content-length'] = String(Buffer.byteLength(rawBody));
        }

        req.method = method;
        req.url = url;
        req.originalUrl = url;
        req.headers = lowerHeaders;
        req.connection = fakeSocket;

        const resHeaders = {};
        const chunks = [];
        let settled = false;

        const res = new http.ServerResponse(req);
        res.assignSocket(fakeSocket);

        const origSetHeader = res.setHeader.bind(res);
        res.setHeader = (name, value) => {
            resHeaders[String(name).toLowerCase()] = value;
            return origSetHeader(name, value);
        };
        const origRemoveHeader = res.removeHeader.bind(res);
        res.removeHeader = (name) => {
            delete resHeaders[String(name).toLowerCase()];
            return origRemoveHeader(name);
        };

        res.write = (chunk) => {
            if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
            return true;
        };

        res.end = (chunk) => {
            if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
            res.headersSent = true;
            res.writableEnded = true;
            if (!settled) {
                settled = true;
                const raw = Buffer.concat(chunks).toString('utf8');
                let parsed = raw;
                try {
                    parsed = raw ? JSON.parse(raw) : null;
                } catch {
                    parsed = raw;
                }
                resolve({
                    status: res.statusCode,
                    headers: resHeaders,
                    body: parsed,
                    rawBody: raw
                });
            }
            return res;
        };

        if (rawBody !== null) req.push(rawBody);
        req.push(null);

        try {
            app(req, res, (err) => {
                if (err && !settled) {
                    settled = true;
                    reject(err);
                }
            });
        } catch (err) {
            if (!settled) {
                settled = true;
                reject(err);
            }
        }
    });
}

module.exports = { injectRequest };
