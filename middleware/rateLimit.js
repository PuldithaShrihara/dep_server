/**
 * Lightweight in-memory sliding-window rate limiter for auth and sensitive endpoints.
 */
function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 20, keyGenerator, message } = {}) {
    const store = new Map();

    function cleanup(now) {
        if (store.size < 1000) return;
        for (const [k, entry] of store.entries()) {
            if (entry.resetAt <= now) {
                store.delete(k);
            }
        }
    }

    const middleware = (req, res, next) => {
        const now = Date.now();
        cleanup(now);

        const key = keyGenerator
            ? keyGenerator(req)
            : `${req.ip || req.connection?.remoteAddress || 'unknown'}:${req.path}`;

        let entry = store.get(key);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            store.set(key, entry);
        }

        entry.count += 1;

        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));

        if (entry.count > max) {
            const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.setHeader('Retry-After', String(retryAfterSec));
            return res.status(429).json({
                message: message || 'Too many requests. Please try again later.'
            });
        }

        next();
    };

    middleware._resetStore = () => store.clear();
    return middleware;
}

module.exports = { createRateLimiter };
