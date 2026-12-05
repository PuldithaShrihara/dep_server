const mongoose = require('mongoose');

const trainingProgramSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        category: { type: String, default: 'Technical', trim: true },
        provider: { type: String, default: '', trim: true },
        scheduledDate: { type: String, default: '' },
        objectives: { type: String, default: '' },
        cost: { type: Number, default: 0, min: 0 },
        status: { type: String, enum: ['Planned', 'In Progress', 'Completed', 'Cancelled'], default: 'Planned' },
        participants: [
            {
                employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
                attended: { type: Boolean, default: false },
                completed: { type: Boolean, default: false },
                score: { type: Number, default: null },
                certificateIssued: { type: Boolean, default: false }
            }
        ]
    },
    { timestamps: true }
);

module.exports = mongoose.models.TrainingProgram || mongoose.model('TrainingProgram', trainingProgramSchema);
