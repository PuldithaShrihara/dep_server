const mongoose = require('mongoose');

const RECRUITMENT_STAGES = [
    'Application Received',
    'Under Review',
    'Shortlisted',
    'Interview Scheduled',
    'Interview Completed',
    'Selected',
    'Offer Issued',
    'Offer Accepted',
    'Employee Onboarding',
    'Rejected'
];

const candidateSchema = new mongoose.Schema(
    {
        vacancyId: { type: mongoose.Schema.Types.ObjectId, ref: 'RecruitmentVacancy', default: null, index: true },
        fullName: { type: String, required: true, trim: true },
        email: { type: String, default: '', trim: true, lowercase: true },
        phone: { type: String, default: '', trim: true },
        nic: { type: String, default: '', trim: true, uppercase: true },
        source: { type: String, default: 'Direct', trim: true },
        appliedDate: { type: String, default: '' },
        cvFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
        stage: { type: String, default: 'Application Received', index: true },
        interviewDate: { type: String, default: '' },
        interviewPanel: { type: [String], default: [] },
        interviewFeedback: { type: String, default: '' },
        evaluationScore: { type: Number, min: 0, max: 100, default: null },
        offerSalaryNote: { type: String, default: '' },
        convertedEmployeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
        remarks: { type: String, default: '' }
    },
    { timestamps: true }
);

module.exports = mongoose.models.Candidate || mongoose.model('Candidate', candidateSchema);
module.exports.RECRUITMENT_STAGES = RECRUITMENT_STAGES;
