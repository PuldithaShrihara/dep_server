const mongoose = require('mongoose');

const FILE_CATEGORIES = [
    'Employee Photo',
    'NIC Copy',
    'Educational Certificate',
    'Employment Contract',
    'CV',
    'Appointment Letter',
    'Confirmation Letter',
    'Service Letter',
    'Employment Confirmation Letter',
    'Warning Letter',
    'Resignation Acceptance Letter',
    'Clearance Certificate',
    'Training Certificate',
    'Insurance Document',
    'Product Image',
    'Task Attachment',
    'Research Document',
    'Creative Asset',
    'Report',
    'General'
];

const fileAssetSchema = new mongoose.Schema(
    {
        organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
        originalName: { type: String, required: true, trim: true },
        storedName: { type: String, required: true, trim: true },
        relativePath: { type: String, required: true, trim: true },
        publicUrl: { type: String, default: '' },
        storageProvider: { type: String, default: 'local' },
        mimeType: { type: String, required: true },
        size: { type: Number, required: true },
        category: { type: String, enum: FILE_CATEGORIES, default: 'General', index: true },
        visibility: { type: String, enum: ['public', 'private', 'confidential'], default: 'private', index: true },
        module: { type: String, default: 'general', index: true },
        ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
        relatedModel: { type: String, default: '' },
        relatedId: { type: String, default: '' },
        expiryDate: { type: String, default: '', index: true }, // YYYY-MM-DD
        verificationStatus: { type: String, enum: ['Pending', 'Verified', 'Rejected'], default: 'Pending' },
        verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        verifiedAt: { type: Date, default: null },
        version: { type: Number, default: 1 },
        previousFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
        notes: { type: String, default: '' },
        isArchived: { type: Boolean, default: false, index: true }
    },
    { timestamps: true }
);

fileAssetSchema.index({ employeeId: 1, category: 1, isArchived: 1 });

module.exports = mongoose.models.FileAsset || mongoose.model('FileAsset', fileAssetSchema);
module.exports.FILE_CATEGORIES = FILE_CATEGORIES;
