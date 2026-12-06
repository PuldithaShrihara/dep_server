const mongoose = require('mongoose');

const packageTemplateSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, unique: true, trim: true },
        packageType: { type: String, default: 'Custom', trim: true },
        description: { type: String, default: '', trim: true },
        selectedModules: { type: [String], default: [] },
        selectedFeatures: { type: [String], default: [] },
        version: { type: Number, default: 1 },
        isSystem: { type: Boolean, default: false },
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

module.exports = mongoose.model('PackageTemplate', packageTemplateSchema);
