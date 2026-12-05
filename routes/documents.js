const express = require('express');
const mongoose = require('mongoose');
const DocumentTemplate = require('../models/DocumentTemplate');
const GeneratedDocument = require('../models/GeneratedDocument');
const Employee = require('../models/Employee');
const Organization = require('../models/Organization');
const { authMiddleware, requireHrAccess, requireSystemAdmin } = require('../middleware/auth');
const { generatePdfBuffer, generateDocxBuffer } = require('../utils/documentExport');

const router = express.Router();

router.use(authMiddleware);

const DEFAULT_TEMPLATES = [
    {
        key: 'appointment_letter',
        name: 'Appointment Letter',
        category: 'appointment',
        htmlTemplate: '<h1>Letter of Appointment</h1><p>Date: {{today}}</p><p>Dear {{employee.fullName}},</p><p>We are pleased to appoint you as <strong>{{employee.designation}}</strong> in the <strong>{{employee.department}}</strong> department at {{company.name}}, effective {{employee.joiningDate}}.</p>'
    },
    {
        key: 'confirmation_letter',
        name: 'Employment Confirmation Letter',
        category: 'confirmation',
        htmlTemplate: '<h1>Confirmation of Employment</h1><p>Date: {{today}}</p><p>Dear {{employee.fullName}},</p><p>Following successful completion of your probation period, your employment as <strong>{{employee.designation}}</strong> at {{company.name}} is hereby confirmed.</p>'
    },
    {
        key: 'service_letter',
        name: 'Service Letter',
        category: 'service',
        htmlTemplate: '<h1>To Whom It May Concern</h1><p>Date: {{today}}</p><p>This is to certify that <strong>{{employee.fullName}}</strong> (NIC: {{employee.nic}}) served at {{company.name}} as <strong>{{employee.designation}}</strong> in the {{employee.department}} department from {{employee.joiningDate}}.</p>'
    },
    {
        key: 'resignation_acceptance',
        name: 'Resignation Acceptance Letter',
        category: 'resignation_acceptance',
        htmlTemplate: '<h1>Acceptance of Resignation</h1><p>Date: {{today}}</p><p>Dear {{employee.fullName}},</p><p>We acknowledge and accept your resignation from {{company.name}}. Your final working date is {{employee.finalWorkingDate}}.</p>'
    },
    {
        key: 'clearance_certificate',
        name: 'Employee Clearance Certificate',
        category: 'clearance',
        htmlTemplate: '<h1>Employee Exit Clearance</h1><p>Employee: {{employee.fullName}} ({{employee.employeeCode}})</p><p>Department: {{employee.department}}</p><p>All company assets and handovers have been verified.</p>'
    },
    {
        key: 'employment_confirmation_letter',
        name: 'Employment Verification / Confirmation Letter',
        category: 'employment_confirmation',
        htmlTemplate: '<h1>Employment Verification Letter</h1><p>Date: {{today}}</p><p>This confirms that <strong>{{employee.fullName}}</strong> (NIC: {{employee.nic}}) is currently employed with {{company.name}} as <strong>{{employee.designation}}</strong> in the {{employee.department}} department since {{employee.joiningDate}}.</p>'
    },
    {
        key: 'monthly_management_report',
        name: 'Monthly Management Summary Report',
        category: 'report',
        htmlTemplate: '<h1>Monthly Management Report — {{company.name}}</h1><p>Date: {{today}}</p><p>Prepared by: {{actor.fullName}}</p><p>{{custom.summary}}</p>'
    }
];

function renderTemplateString(tpl, vars) {
    return String(tpl || '').replace(/\{\{([\w.]+)\}\}/g, (_, pathKey) => {
        const parts = pathKey.split('.');
        let cur = vars;
        for (const p of parts) {
            if (cur == null) return '';
            cur = cur[p];
        }
        return cur != null ? String(cur) : '';
    });
}

router.get('/templates', requireHrAccess, async (req, res, next) => {
    try {
        let templates = await DocumentTemplate.find().sort({ name: 1 }).lean();
        if (templates.length === 0) {
            await DocumentTemplate.insertMany(DEFAULT_TEMPLATES);
            templates = await DocumentTemplate.find().sort({ name: 1 }).lean();
        }
        res.json({ templates });
    } catch (err) {
        next(err);
    }
});

router.post('/templates', requireSystemAdmin, async (req, res, next) => {
    try {
        const { key, name, category, htmlTemplate } = req.body || {};
        if (!key || !name || !htmlTemplate) {
            return res.status(400).json({ message: 'key, name, and htmlTemplate are required' });
        }
        const doc = await DocumentTemplate.create({ key, name, category: category || 'other', htmlTemplate });
        res.status(201).json(doc);
    } catch (err) {
        next(err);
    }
});

router.post('/generate', requireHrAccess, async (req, res, next) => {
    try {
        const { templateKey, employeeId, title } = req.body || {};
        const tpl = await DocumentTemplate.findOne({ key: templateKey }).lean();
        if (!tpl) return res.status(404).json({ message: 'Document template not found' });

        let emp = {};
        if (employeeId) {
            if (!mongoose.Types.ObjectId.isValid(employeeId)) {
                return res.status(400).json({ message: 'Invalid employeeId' });
            }
            emp = await Employee.findById(employeeId).lean();
            if (!emp) return res.status(404).json({ message: 'Employee not found' });
        }

        const org = (await Organization.findOne({ isDefault: true }).lean()) || { name: 'Fadna' };
        const renderedHtml = renderTemplateString(tpl.htmlTemplate, {
            today: new Date().toISOString().slice(0, 10),
            company: org,
            employee: {
                ...emp,
                finalWorkingDate: emp?.resignationDetails?.finalWorkingDate || ''
            }
        });

        const generated = await GeneratedDocument.create({
            templateId: tpl._id,
            templateKey: tpl.key,
            title: title || `${tpl.name} — ${emp.fullName || 'General'}`,
            employeeId: emp._id || null,
            renderedHtml,
            status: 'Draft',
            generatedBy: req.user.id
        });

        res.status(201).json(generated);
    } catch (err) {
        next(err);
    }
});

router.get('/generated', requireHrAccess, async (req, res, next) => {
    try {
        const docs = await GeneratedDocument.find()
            .populate('employeeId', 'fullName employeeCode department')
            .sort({ createdAt: -1 })
            .limit(100)
            .lean();
        res.json({ documents: docs });
    } catch (err) {
        next(err);
    }
});

router.patch('/generated/:id/approve', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid document id' });
        }
        const doc = await GeneratedDocument.findByIdAndUpdate(
            req.params.id,
            { $set: { status: 'Approved', approvedBy: req.user.id, approvedAt: new Date() } },
            { returnDocument: 'after' }
        );
        if (!doc) return res.status(404).json({ message: 'Document not found' });
        res.json(doc);
    } catch (err) {
        next(err);
    }
});

router.get('/generated/:id/download', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid document id' });
        }
        const doc = await GeneratedDocument.findById(req.params.id).lean();
        if (!doc) return res.status(404).json({ message: 'Generated document not found' });

        const format = String(req.query.format || 'pdf').toLowerCase();
        const safeName = String(doc.title || 'document').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);

        if (format === 'docx') {
            const buf = generateDocxBuffer({ title: doc.title, html: doc.renderedHtml });
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
            res.setHeader('Content-Disposition', `attachment; filename="${safeName}.docx"`);
            return res.send(buf);
        }

        if (format === 'html') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Content-Disposition', `inline; filename="${safeName}.html"`);
            return res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${doc.title}</title></head><body style="font-family:sans-serif;max-width:800px;margin:40px auto;line-height:1.6">${doc.renderedHtml}</body></html>`);
        }

        const pdfBuf = generatePdfBuffer({
            title: doc.title,
            subtitle: `Status: ${doc.status || 'Draft'} | Generated: ${new Date(doc.createdAt || Date.now()).toISOString().slice(0, 10)}`,
            html: doc.renderedHtml
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
        return res.send(pdfBuf);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
module.exports.renderTemplateString = renderTemplateString;
