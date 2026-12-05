const Notification = require('../models/Notification');
const User = require('../models/User');
const { sendEmail } = require('./emailService');

async function createNotification({
    recipientUserId,
    title,
    message,
    category = 'system',
    link = '',
    dedupeKey = null,
    sendEmailAlert = false
}) {
    if (!recipientUserId) return null;

    if (dedupeKey) {
        const existing = await Notification.findOne({ recipientUserId, dedupeKey }).lean();
        if (existing) return existing;
    }

    let emailStatus = 'skipped';
    if (sendEmailAlert) {
        const user = await User.findById(recipientUserId).select('email notificationPreferences').lean();
        if (user?.email && user.notificationPreferences?.email !== false) {
            const res = await sendEmail({
                to: user.email,
                subject: title,
                text: message
            });
            emailStatus = res.delivered ? 'sent' : 'failed';
        }
    }

    return Notification.create({
        recipientUserId,
        title,
        message,
        category,
        link,
        dedupeKey,
        emailStatus
    });
}

module.exports = { createNotification };
