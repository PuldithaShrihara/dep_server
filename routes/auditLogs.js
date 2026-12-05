const express = require('express');
const AuditLog = require('../models/AuditLog');
const { authMiddleware, requireAdmin } = require('../middleware/auth');
const { escapeRegex } = require('../middleware/security');

const router = express.Router();

router.use(authMiddleware, requireAdmin);

router.get('/', async (req, res, next) => {
    try {
        const { module, action, username, search, fromDate, toDate, page = 1, limit = 50 } = req.query;
        const filter = {};
        if (module && module !== 'all') filter.module = module;
        if (action && action !== 'all') filter.action = action;
        if (username) filter.actorUsername = new RegExp(escapeRegex(String(username).trim()), 'i');
        if (search && String(search).trim()) {
            const rx = new RegExp(escapeRegex(String(search).trim()), 'i');
            filter.$or = [{ summary: rx }, { action: rx }, { actorUsername: rx }, { resourceType: rx }];
        }
        if (fromDate || toDate) {
            filter.createdAt = {};
            if (fromDate) filter.createdAt.$gte = new Date(fromDate);
            if (toDate) filter.createdAt.$lte = new Date(toDate);
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
        const skip = (pageNum - 1) * limitNum;

        const [totalRecords, data] = await Promise.all([
            AuditLog.countDocuments(filter),
            AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean()
        ]);

        res.json({
            data,
            currentPage: pageNum,
            totalPages: Math.ceil(totalRecords / limitNum),
            totalRecords
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
