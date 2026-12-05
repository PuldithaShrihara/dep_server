const mongoose = require('mongoose');

const recruitmentVacancySchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        department: { type: String, default: '', trim: true },
        designation: { type: String, default: '', trim: true },
        employmentType: { type: String, default: 'Permanent' },
        headcount: { type: Number, default: 1, min: 1 },
        description: { type: String, default: '' },
        requirements: { type: String, default: '' },
        status: { type: String, enum: ['Open', 'On Hold', 'Closed'], default: 'Open' },
        closingDate: { type: String, default: '' },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.RecruitmentVacancy || mongoose.model('RecruitmentVacancy', recruitmentVacancySchema);
