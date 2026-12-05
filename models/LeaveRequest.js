const mongoose = require('mongoose');

const leaveRequestSchema = new mongoose.Schema(
    {
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        leaveType: { type: String, required: true, trim: true },
        startDate: { type: String, required: true, index: true },
        endDate: { type: String, required: true },
        isHalfDay: { type: Boolean, default: false },
        daysCount: { type: Number, required: true, min: 0.5 },
        reason: { type: String, default: '', trim: true },
        supportingFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
        status: {
            type: String,
            enum: ['Pending', 'ClarificationRequested', 'Approved', 'Rejected', 'Cancelled'],
            default: 'Pending',
            index: true
        },
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        reviewedAt: { type: Date, default: null },
        reviewComment: { type: String, default: '' }
    },
    { timestamps: true }
);

module.exports = mongoose.models.LeaveRequest || mongoose.model('LeaveRequest', leaveRequestSchema);
