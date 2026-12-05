const mongoose = require('mongoose');

const probationReviewSchema = new mongoose.Schema(
    {
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
        startDate: { type: String, required: true },
        expectedEndDate: { type: String, required: true },
        supervisorFeedback: { type: String, default: '' },
        hrFeedback: { type: String, default: '' },
        decision: { type: String, enum: ['Pending', 'Confirmed', 'Extended', 'Terminated'], default: 'Pending' },
        extendedUntil: { type: String, default: '' },
        confirmedDate: { type: String, default: '' },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.ProbationReview || mongoose.model('ProbationReview', probationReviewSchema);
