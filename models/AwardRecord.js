const mongoose = require('mongoose');

const awardRecordSchema = new mongoose.Schema(
    {
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
        category: {
            type: String,
            enum: ['Best Employee', 'Attendance Incentive', 'Performance Incentive', 'Long Service', 'Special Recognition'],
            required: true
        },
        title: { type: String, required: true, trim: true },
        awardPeriod: { type: String, default: '' },
        criteriaNotes: { type: String, default: '' },
        status: { type: String, enum: ['Nominated', 'Approved', 'Declined'], default: 'Nominated' },
        nominatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        approvedAt: { type: Date, default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.AwardRecord || mongoose.model('AwardRecord', awardRecordSchema);
