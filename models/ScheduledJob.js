const mongoose = require('mongoose');

const jobRunSchema = new mongoose.Schema(
    {
        startedAt: { type: Date, required: true },
        finishedAt: { type: Date, default: null },
        status: { type: String, enum: ['Running', 'Succeeded', 'Failed', 'Skipped'], default: 'Running' },
        summary: { type: String, default: '' },
        itemsProcessed: { type: Number, default: 0 },
        error: { type: String, default: '' }
    },
    { _id: true }
);

const scheduledJobSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true, trim: true },
        name: { type: String, required: true, trim: true },
        description: { type: String, default: '' },
        scheduleType: { type: String, enum: ['daily', 'weekly', 'monthly', 'hourly', 'manual'], default: 'daily' },
        isEnabled: { type: Boolean, default: true },
        lockUntil: { type: Date, default: null },
        lastRunAt: { type: Date, default: null },
        lastSuccessKey: { type: String, default: '' },
        retryCount: { type: Number, default: 0 },
        maxRetries: { type: Number, default: 3 },
        runHistory: { type: [jobRunSchema], default: [] }
    },
    { timestamps: true }
);

module.exports = mongoose.models.ScheduledJob || mongoose.model('ScheduledJob', scheduledJobSchema);
