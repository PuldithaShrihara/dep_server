const mongoose = require('mongoose');

const resignedEmployeeEntrySchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
        offboardingId: { type: mongoose.Schema.Types.ObjectId, ref: 'OffboardingRecord', default: null },
        month: { type: Number, required: true, min: 1, max: 12, index: true },
        year: { type: Number, required: true, min: 2000, max: 2100, index: true },

        fullName: { type: String, required: true, trim: true },
        department: { type: String, default: '', trim: true },

        // Tracking the 6 core clearance functions
        tasks: {
            exitInterview: { type: String, default: 'Pending' },
            resignationLetter: { type: String, default: 'Pending' },
            acceptanceLetter: { type: String, default: 'Pending' },
            serviceLetter: { type: String, default: 'Pending' },
            clearanceForm: { type: String, default: 'Pending' },
            documentHandover: { type: String, default: 'Pending' }
        },

        observedById: { type: mongoose.Schema.Types.ObjectId, ref: 'HrMember', default: null },
        observedByName: { type: String, default: '', trim: true },
        remarks: { type: String, default: '', trim: true },
        completed: { type: Boolean, default: false },
        isArchived: { type: Boolean, default: false, index: true },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true, optimisticConcurrency: true }
);

resignedEmployeeEntrySchema.index({ month: 1, year: 1, isArchived: 1 });

module.exports = mongoose.models.ResignedEmployeeEntry || mongoose.model('ResignedEmployeeEntry', resignedEmployeeEntrySchema);
