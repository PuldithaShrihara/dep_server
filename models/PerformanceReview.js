const mongoose = require('mongoose');

const performanceReviewSchema = new mongoose.Schema(
    {
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
        reviewPeriod: { type: String, required: true, trim: true },
        objectives: [
            {
                title: String,
                target: String,
                weightPercent: Number,
                achievedScore: Number
            }
        ],
        selfEvaluation: { type: String, default: '' },
        supervisorEvaluation: { type: String, default: '' },
        hrEvaluation: { type: String, default: '' },
        rating: { type: Number, min: 1, max: 5, default: null },
        ratingScaleLabel: { type: String, default: '' },
        developmentGoals: { type: String, default: '' },
        pipRequired: { type: Boolean, default: false },
        status: {
            type: String,
            enum: ['Draft', 'SelfReview', 'SupervisorReview', 'HRReview', 'Completed'],
            default: 'Draft'
        }
    },
    { timestamps: true }
);

module.exports = mongoose.models.PerformanceReview || mongoose.model('PerformanceReview', performanceReviewSchema);
