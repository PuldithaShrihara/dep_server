const mongoose = require('mongoose');

const onboardingTaskSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        category: { type: String, default: 'General' },
        assignedTo: { type: String, default: '' },
        dueDate: { type: String, default: '' },
        status: { type: String, enum: ['Pending', 'In Progress', 'Completed'], default: 'Pending' },
        completedAt: { type: Date, default: null },
        remarks: { type: String, default: '' }
    },
    { _id: true }
);

const onboardingRecordSchema = new mongoose.Schema(
    {
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, unique: true },
        status: { type: String, enum: ['Not Started', 'In Progress', 'Completed'], default: 'In Progress' },
        startedAt: { type: String, default: '' },
        completedAt: { type: Date, default: null },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        checklist: { type: [onboardingTaskSchema], default: [] }
    },
    { timestamps: true }
);

module.exports = mongoose.models.OnboardingRecord || mongoose.model('OnboardingRecord', onboardingRecordSchema);
