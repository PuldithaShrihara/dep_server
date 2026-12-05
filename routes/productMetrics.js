const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { authMiddleware, departmentEditMiddleware } = require('../middleware/auth');
const ProductMetric = require('../models/ProductMetric');
const Product = require('../models/Product');

// GET /api/products/metrics
router.get('/metrics', authMiddleware, async (req, res, next) => {
    try {
        const { month, year } = req.query;
        if (!month || !year) {
            return res.status(400).json({ message: 'Month and year are required' });
        }
        const parsedYear = Number(year);
        if (!Number.isFinite(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
            return res.status(400).json({ message: 'Invalid year' });
        }

        const metrics = await ProductMetric.find({ month: String(month), year: parsedYear }).lean();
        res.json(metrics);
    } catch (err) {
        next(err);
    }
});

// GET /api/products/:productId/metrics
router.get('/:productId/metrics', authMiddleware, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.productId)) {
            return res.status(400).json({ message: 'Invalid product id' });
        }
        const { month, year } = req.query;
        if (!month || !year) {
            return res.status(400).json({ message: 'Month and year are required' });
        }
        const parsedYear = Number(year);
        if (!Number.isFinite(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
            return res.status(400).json({ message: 'Invalid year' });
        }

        const metric = await ProductMetric.findOne({
            productId: req.params.productId,
            month: String(month),
            year: parsedYear
        }).lean();

        res.json(metric || { monthlyBudget: '', monthlyTarget: '' });
    } catch (err) {
        next(err);
    }
});

// PUT /api/products/:productId/metrics
// departmentEditMiddleware now accurately resolves product -> product.departmentId!
router.put('/:productId/metrics', authMiddleware, departmentEditMiddleware, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.productId)) {
            return res.status(400).json({ message: 'Invalid product id' });
        }
        const { month, year, monthlyBudget, monthlyTarget } = req.body || {};

        if (!month || !year) {
            return res.status(400).json({ message: 'Month and year are required' });
        }
        const parsedYear = Number(year);
        if (!Number.isFinite(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
            return res.status(400).json({ message: 'Invalid year' });
        }

        const product = await Product.findById(req.params.productId).lean();
        if (!product) {
            return res.status(404).json({ message: 'Product not found' });
        }

        const parseNumberValue = (val) => {
            if (val === '' || val === null || val === undefined) return null;
            const parsed = Number(val);
            return Number.isNaN(parsed) ? NaN : parsed;
        };

        const parsedTarget = parseNumberValue(monthlyTarget);
        if (parsedTarget !== null && (!Number.isFinite(parsedTarget) || parsedTarget < 0)) {
            return res.status(400).json({ message: 'Monthly Target must be a valid non-negative finite number' });
        }

        const finalBudget = (monthlyBudget === '' || monthlyBudget === null || monthlyBudget === undefined)
            ? null
            : String(monthlyBudget).trim();

        const metric = await ProductMetric.findOneAndUpdate(
            {
                productId: req.params.productId,
                month: String(month),
                year: parsedYear
            },
            {
                $set: {
                    monthlyBudget: finalBudget,
                    monthlyTarget: parsedTarget,
                    updatedBy: req.user.id
                }
            },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        );

        res.json(metric);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
