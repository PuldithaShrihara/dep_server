const express = require('express');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Plan = require('../models/Plan');
const { authMiddleware, departmentEditMiddleware } = require('../middleware/auth');
const { createSecureUpload, ALLOWED_IMAGE_TYPES, safeDeleteStoredFile } = require('../middleware/upload');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

const uploadProductImage = createSecureUpload({
    subDir: 'products',
    maxSizeBytes: 5 * 1024 * 1024,
    allowMap: ALLOWED_IMAGE_TYPES,
    fieldName: 'image',
    required: false
});

router.get('/', authMiddleware, async (req, res, next) => {
    try {
        const { departmentId, includeArchived } = req.query;
        const filter = {};
        if (departmentId) {
            if (!mongoose.Types.ObjectId.isValid(departmentId)) {
                return res.status(400).json({ message: 'Invalid departmentId' });
            }
            filter.departmentId = departmentId;
        }
        if (includeArchived !== 'true') {
            filter.isArchived = { $ne: true };
        }
        const products = await Product.find(filter).sort({ createdAt: -1 }).lean();
        res.json(products);
    } catch (err) {
        next(err);
    }
});

// Upload image + verify department edit authorization (blocks read-only & unauthorized departments)
router.post('/', authMiddleware, ...uploadProductImage, departmentEditMiddleware, async (req, res, next) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const { name, description = '', category = '', planId, departmentId } = body;

        if (!name || !String(name).trim()) {
            if (req.savedFile) safeDeleteStoredFile(req.savedFile.relativePath);
            return res.status(400).json({ message: 'Product name is required' });
        }

        if (!req.savedFile) {
            return res.status(400).json({ message: 'Please upload a valid product image (JPG, PNG, WEBP, GIF up to 5MB).' });
        }

        let linkedPlan = null;
        let finalDeptId = departmentId && mongoose.Types.ObjectId.isValid(departmentId) ? departmentId : null;
        if (planId) {
            if (!mongoose.Types.ObjectId.isValid(planId)) {
                safeDeleteStoredFile(req.savedFile.relativePath);
                return res.status(400).json({ message: 'Invalid planId' });
            }
            linkedPlan = await Plan.findById(planId);
            if (!linkedPlan) {
                safeDeleteStoredFile(req.savedFile.relativePath);
                return res.status(404).json({ message: 'Plan not found' });
            }
            if (!finalDeptId && linkedPlan.department) {
                finalDeptId = linkedPlan.department;
            }
        }

        if (!finalDeptId && req.targetDepartment?._id) {
            finalDeptId = req.targetDepartment._id;
        }
        if (!finalDeptId) {
            safeDeleteStoredFile(req.savedFile.relativePath);
            return res.status(400).json({ message: 'Valid departmentId or planId is required' });
        }

        const imagePath = req.savedFile.publicUrl;

        const product = new Product({
            organizationId: req.user.organizationId || null,
            name: String(name).trim(),
            description: String(description || '').trim(),
            category: String(category || '').trim(),
            image: imagePath,
            imageUrl: imagePath,
            createdInPlanId: linkedPlan ? linkedPlan._id : null,
            planId: linkedPlan ? linkedPlan._id : null,
            departmentId: finalDeptId
        });

        const savedProduct = await product.save();

        if (linkedPlan) {
            await Plan.findByIdAndUpdate(
                linkedPlan._id,
                { $addToSet: { products: savedProduct._id } }
            );
        }

        await recordAudit({
            req,
            action: 'PRODUCT_CREATED',
            module: 'marketing',
            resourceType: 'Product',
            resourceId: savedProduct._id,
            summary: `Created product "${savedProduct.name}"`
        });

        res.status(201).json(savedProduct);
    } catch (err) {
        if (req.savedFile) safeDeleteStoredFile(req.savedFile.relativePath);
        next(err);
    }
});

// Safe product update & image replacement
router.patch('/:productId', authMiddleware, ...uploadProductImage, departmentEditMiddleware, async (req, res, next) => {
    try {
        const { productId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            if (req.savedFile) safeDeleteStoredFile(req.savedFile.relativePath);
            return res.status(400).json({ message: 'Invalid product id' });
        }

        const product = await Product.findById(productId);
        if (!product) {
            if (req.savedFile) safeDeleteStoredFile(req.savedFile.relativePath);
            return res.status(404).json({ message: 'Product not found' });
        }

        const { name, description, category } = req.body || {};
        if (name !== undefined && String(name).trim()) product.name = String(name).trim();
        if (description !== undefined) product.description = String(description).trim();
        if (category !== undefined) product.category = String(category).trim();

        const oldImage = product.image;
        if (req.savedFile) {
            product.image = req.savedFile.publicUrl;
            product.imageUrl = req.savedFile.publicUrl;
        }

        await product.save();

        if (req.savedFile && oldImage && oldImage !== product.image) {
            safeDeleteStoredFile(oldImage);
        }

        await recordAudit({
            req,
            action: 'PRODUCT_UPDATED',
            module: 'marketing',
            resourceType: 'Product',
            resourceId: product._id,
            summary: `Updated product "${product.name}"`
        });

        res.json(product);
    } catch (err) {
        if (req.savedFile) safeDeleteStoredFile(req.savedFile.relativePath);
        next(err);
    }
});

// Safe archive of product
router.delete('/:productId', authMiddleware, departmentEditMiddleware, async (req, res, next) => {
    try {
        const { productId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).json({ message: 'Invalid product id' });
        }
        const product = await Product.findByIdAndUpdate(
            productId,
            { $set: { isArchived: true } },
            { new: true }
        );
        if (!product) return res.status(404).json({ message: 'Product not found' });

        await recordAudit({
            req,
            action: 'PRODUCT_ARCHIVED',
            module: 'marketing',
            resourceType: 'Product',
            resourceId: product._id,
            summary: `Archived product "${product.name}"`
        });

        res.json({ message: 'Product archived', product });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
