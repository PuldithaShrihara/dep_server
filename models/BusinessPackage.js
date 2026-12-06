const mongoose = require('mongoose');

const businessPackageSchema = new mongoose.Schema(
    {
        organizationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Organization',
            required: true,
            index: true
        },
        templateId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'PackageTemplate',
            default: null
        },
        packageName: { type: String, required: true, trim: true },
        description: { type: String, default: '', trim: true },
        packageType: { type: String, default: 'Custom', trim: true },
        implementationNotes: { type: String, default: '', trim: true },
        agreedImplementationPrice: { type: Number, default: 0, min: 0 },
        maintenancePrice: { type: Number, default: 0, min: 0 },
        status: {
            type: String,
            enum: ['Draft', 'Active', 'Suspended', 'Archived'],
            default: 'Active',
            index: true
        },
        version: { type: Number, default: 1 },
        selectedModules: { type: [String], default: [] },
        selectedFeatures: { type: [String], default: [] },
        includedDependencies: { type: [String], default: [] },
        adminUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        provisionedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        provisioningStatus: {
            type: String,
            enum: ['Pending', 'Provisioned', 'Failed'],
            default: 'Provisioned'
        },
        clientInfoSnapshot: {
            companyName: { type: String, default: '' },
            industry: { type: String, default: '' },
            contactPerson: { type: String, default: '' },
            contactEmail: { type: String, default: '' },
            contactPhone: { type: String, default: '' },
            employeeCountEstimate: { type: Number, default: 0 },
            branchCountEstimate: { type: Number, default: 1 }
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('BusinessPackage', businessPackageSchema);
