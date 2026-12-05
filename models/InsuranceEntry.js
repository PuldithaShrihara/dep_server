const mongoose = require('mongoose');

const insuranceEntrySchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
        policyId: { type: mongoose.Schema.Types.ObjectId, ref: 'InsurancePolicy', default: null },
        namespace: { type: String, required: true, index: true, trim: true }, // e.g. 'life-insurance' | 'general-insurance'
        categoryKey: { type: String, required: true, index: true, trim: true },
        month: { type: Number, required: true, min: 1, max: 12, index: true },
        year: { type: Number, required: true, min: 2000, max: 2100, index: true },

        fullName: { type: String, required: true, trim: true },
        email: { type: String, default: '', trim: true },
        phone: { type: String, default: '', trim: true },
        department: { type: String, default: '', trim: true },

        status: { type: String, default: 'In Progress', trim: true },
        assignedDate: { type: String, default: '', trim: true },
        observedById: { type: mongoose.Schema.Types.ObjectId, ref: 'HrMember', default: null },
        observedByName: { type: String, default: '', trim: true },
        remarks: { type: String, default: '', trim: true },

        completed: { type: Boolean, default: false, index: true },
        completedDate: { type: String, default: '', trim: true },
        isArchived: { type: Boolean, default: false, index: true },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true, optimisticConcurrency: true }
);

insuranceEntrySchema.index({ namespace: 1, month: 1, year: 1, isArchived: 1 });

module.exports = mongoose.models.InsuranceEntry || mongoose.model('InsuranceEntry', insuranceEntrySchema);
