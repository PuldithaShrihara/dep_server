const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    category: { type: String, default: '' },
    image: { type: String, default: '' },
    imageUrl: { type: String, default: '' },
    fileAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
    createdInPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    isArchived: { type: Boolean, default: false, index: true }
}, { timestamps: true });

productSchema.index({ departmentId: 1, isArchived: 1 });

module.exports = mongoose.models.Product || mongoose.model('Product', productSchema);
