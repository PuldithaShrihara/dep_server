const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
    {
        recipientUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        title: { type: String, required: true, trim: true },
        message: { type: String, required: true, trim: true },
        category: {
            type: String,
            enum: ['task', 'plan', 'hr', 'leave', 'attendance', 'insurance', 'probation', 'approval', 'system'],
            default: 'system',
            index: true
        },
        link: { type: String, default: '' },
        isRead: { type: Boolean, default: false, index: true },
        readAt: { type: Date, default: null },
        emailStatus: { type: String, enum: ['skipped', 'sent', 'failed'], default: 'skipped' },
        dedupeKey: { type: String, default: null, index: true }
    },
    { timestamps: true }
);

notificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
