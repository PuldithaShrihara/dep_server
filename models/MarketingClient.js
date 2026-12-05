const mongoose = require('mongoose');

const marketingClientSchema = new mongoose.Schema(
    {
        companyName: { type: String, required: true, trim: true },
        brandName: { type: String, default: '', trim: true },
        contactPerson: { type: String, default: '', trim: true },
        contactEmail: { type: String, default: '', trim: true, lowercase: true },
        contactPhone: { type: String, default: '', trim: true },
        servicePackage: { type: String, default: '', trim: true },
        contractStart: { type: String, default: '' },
        contractEnd: { type: String, default: '' },
        accountManager: { type: String, default: '', trim: true },
        status: { type: String, enum: ['Active', 'Onboarding', 'Paused', 'Completed'], default: 'Active' },
        notes: { type: String, default: '' },
        isArchived: { type: Boolean, default: false }
    },
    { timestamps: true }
);

module.exports = mongoose.models.MarketingClient || mongoose.model('MarketingClient', marketingClientSchema);
