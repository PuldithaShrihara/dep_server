const mongoose = require('mongoose');

const generatedDocumentSchema = new mongoose.Schema(
    {
        templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'DocumentTemplate', default: null },
        templateKey: { type: String, default: '' },
        title: { type: String, required: true, trim: true },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
        renderedHtml: { type: String, required: true },
        status: { type: String, enum: ['Draft', 'Approved', 'Issued'], default: 'Draft' },
        generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        approvedAt: { type: Date, default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.models.GeneratedDocument || mongoose.model('GeneratedDocument', generatedDocumentSchema);
