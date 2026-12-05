const mongoose = require('mongoose');

const documentTemplateSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true, trim: true },
        name: { type: String, required: true, trim: true },
        category: {
            type: String,
            enum: ['appointment', 'confirmation', 'service', 'resignation_acceptance', 'clearance', 'report', 'other'],
            default: 'other'
        },
        htmlTemplate: { type: String, required: true },
        isActive: { type: Boolean, default: true }
    },
    { timestamps: true }
);

module.exports = mongoose.models.DocumentTemplate || mongoose.model('DocumentTemplate', documentTemplateSchema);
