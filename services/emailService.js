/**
 * Pluggable Email Delivery Service (Phase 1 & Phase 3.5).
 * Supports:
 * - Resend HTTP API (when RESEND_API_KEY and EMAIL_FROM are configured)
 * - Custom Webhook / SMTP Bridge (when EMAIL_WEBHOOK_URL is configured)
 * - In-memory capture sink when NODE_ENV === 'test'
 *
 * Never invents credentials or pretends live emails were sent when unconfigured.
 */
const sentLog = [];

function getEmailProviderStatus() {
    if (process.env.NODE_ENV === 'test') {
        return { configured: true, provider: 'test-sink' };
    }
    if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
        return { configured: true, provider: 'resend' };
    }
    if (process.env.EMAIL_WEBHOOK_URL) {
        return { configured: true, provider: 'webhook' };
    }
    return {
        configured: false,
        provider: 'unconfigured',
        note: 'Set RESEND_API_KEY + EMAIL_FROM (or EMAIL_WEBHOOK_URL) in environment variables to enable live email delivery.'
    };
}

async function sendEmail({ to, subject, text = '', html = '' }) {
    const status = getEmailProviderStatus();
    if (!to) {
        return { delivered: false, provider: status.provider, error: 'Missing recipient email address' };
    }

    if (process.env.NODE_ENV === 'test') {
        const record = { to, subject, text, html, sentAt: new Date().toISOString() };
        sentLog.push(record);
        return { delivered: true, provider: 'test-sink', messageId: `test-${sentLog.length}` };
    }

    if (!status.configured) {
        return {
            delivered: false,
            provider: 'unconfigured',
            error: status.note
        };
    }

    try {
        if (status.provider === 'resend') {
            const resp = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    from: process.env.EMAIL_FROM,
                    to: Array.isArray(to) ? to : [to],
                    subject,
                    text,
                    ...(html ? { html } : {})
                })
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok) {
                return { delivered: false, provider: 'resend', error: data?.message || `HTTP ${resp.status}` };
            }
            return { delivered: true, provider: 'resend', messageId: data?.id || null };
        }

        if (status.provider === 'webhook') {
            const resp = await fetch(process.env.EMAIL_WEBHOOK_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(process.env.EMAIL_WEBHOOK_SECRET
                        ? { 'x-email-secret': process.env.EMAIL_WEBHOOK_SECRET }
                        : {})
                },
                body: JSON.stringify({ to, subject, text, html })
            });
            if (!resp.ok) {
                return { delivered: false, provider: 'webhook', error: `HTTP ${resp.status}` };
            }
            return { delivered: true, provider: 'webhook', messageId: `wh-${Date.now()}` };
        }
    } catch (err) {
        return { delivered: false, provider: status.provider, error: err.message };
    }

    return { delivered: false, provider: 'unconfigured', error: 'No email transport available' };
}

function getTestSentEmails() {
    return sentLog;
}

function clearTestSentEmails() {
    sentLog.length = 0;
}

module.exports = {
    getEmailProviderStatus,
    sendEmail,
    getTestSentEmails,
    clearTestSentEmails
};
