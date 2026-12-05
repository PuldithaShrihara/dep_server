const mongoose = require('mongoose');

const shiftSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        startTime: { type: String, required: true, default: '08:30' },
        endTime: { type: String, required: true, default: '17:00' },
        graceMinutes: { type: Number, default: 15, min: 0 },
        standardHours: { type: Number, default: 8.5, min: 1 },
        isDefault: { type: Boolean, default: false }
    },
    { timestamps: true }
);

module.exports = mongoose.models.Shift || mongoose.model('Shift', shiftSchema);
