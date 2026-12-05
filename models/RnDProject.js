const mongoose = require('mongoose');

const rndProjectSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        objective: { type: String, default: '' },
        stage: {
            type: String,
            enum: ['Ideation', 'Formulation', 'Lab Testing', 'Stability', 'Pilot', 'Ready for Launch', 'Launched'],
            default: 'Ideation',
            index: true
        },
        leadName: { type: String, default: '', trim: true },
        teamMembers: { type: [String], default: [] },
        startDate: { type: String, default: '' },
        targetLaunchDate: { type: String, default: '' },
        researchCost: { type: Number, default: 0, min: 0 },
        approvalStatus: {
            type: String,
            enum: ['Draft', 'Pending Review', 'Approved', 'Revision Required'],
            default: 'Draft'
        },
        experiments: [
            {
                title: { type: String, required: true },
                hypothesis: { type: String, default: '' },
                observations: { type: String, default: '' },
                result: { type: String, default: '' },
                date: { type: String, default: '' }
            }
        ],
        samples: [
            {
                sampleCode: { type: String, required: true },
                batchNo: { type: String, default: '' },
                status: { type: String, enum: ['Prepared', 'Testing', 'Passed', 'Failed'], default: 'Prepared' },
                notes: { type: String, default: '' }
            }
        ],
        tests: [
            {
                testName: { type: String, required: true },
                standard: { type: String, default: '' },
                result: { type: String, default: '' },
                passed: { type: Boolean, default: false },
                testedAt: { type: String, default: '' }
            }
        ],
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

module.exports = mongoose.models.RnDProject || mongoose.model('RnDProject', rndProjectSchema);
