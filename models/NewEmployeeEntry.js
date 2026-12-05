const mongoose = require('mongoose');

const NewEmployeeEntrySchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
        month: { type: Number, required: true, min: 1, max: 12, index: true },
        year: { type: Number, required: true, min: 2000, max: 2100, index: true },
        fullName: { type: String, default: '', trim: true },
        nameWithInitial: { type: String, default: '', trim: true },
        nic: { type: String, default: '', trim: true },
        dob: { type: String, default: '', trim: true },
        department: { type: String, default: '', trim: true },
        contactNo: { type: String, default: '', trim: true },
        remarks: { type: String, default: '', trim: true },
        sortOrder: { type: Number, default: 0 },
        isArchived: { type: Boolean, default: false, index: true },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    { timestamps: true, optimisticConcurrency: true }
);

NewEmployeeEntrySchema.index({ month: 1, year: 1, sortOrder: 1 });
NewEmployeeEntrySchema.index({ month: 1, year: 1, nic: 1 });

module.exports = mongoose.models.NewEmployeeEntry || mongoose.model('NewEmployeeEntry', NewEmployeeEntrySchema);
