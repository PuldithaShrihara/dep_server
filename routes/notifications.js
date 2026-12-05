const express = require('express');
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

router.use(authMiddleware);

router.get('/', async (req, res, next) => {
    try {
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
        const [items, unreadCount] = await Promise.all([
            Notification.find({ recipientUserId: req.user.id })
                .sort({ createdAt: -1 })
                .limit(limit)
                .lean(),
            Notification.countDocuments({ recipientUserId: req.user.id, isRead: false })
        ]);
        res.json({ notifications: items, unreadCount });
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/read', async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid notification id' });
        }
        const updated = await Notification.findOneAndUpdate(
            { _id: req.params.id, recipientUserId: req.user.id },
            { $set: { isRead: true, readAt: new Date() } },
            { returnDocument: 'after' }
        );
        if (!updated) return res.status(404).json({ message: 'Notification not found' });
        res.json(updated);
    } catch (err) {
        next(err);
    }
});

router.patch('/read-all', async (req, res, next) => {
    try {
        await Notification.updateMany(
            { recipientUserId: req.user.id, isRead: false },
            { $set: { isRead: true, readAt: new Date() } }
        );
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

router.put('/preferences', async (req, res, next) => {
    try {
        const prefs = req.body || {};
        const update = {
            'notificationPreferences.inApp': prefs.inApp !== false,
            'notificationPreferences.email': prefs.email !== false,
            'notificationPreferences.taskReminders': prefs.taskReminders !== false,
            'notificationPreferences.hrAlerts': prefs.hrAlerts !== false,
            'notificationPreferences.reports': prefs.reports !== false
        };
        const user = await User.findByIdAndUpdate(
            req.user.id,
            { $set: update },
            { returnDocument: 'after' }
        ).select('notificationPreferences');
        res.json({ notificationPreferences: user?.notificationPreferences || {} });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
