const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const NewEmployeeEntry = require('../models/NewEmployeeEntry');
const InsuranceEntry = require('../models/InsuranceEntry');
const ResignedEmployeeEntry = require('../models/ResignedEmployeeEntry');
const { authMiddleware, requireHrAccess, requireSystemAdmin } = require('../middleware/auth');
const { escapeRegex } = require('../middleware/security');
const { parseSriLankanNic } = require('../utils/nicParser');
const { recordAudit } = require('../services/auditService');

const router = express.Router();

router.use(authMiddleware);

function sanitizeEmployeeForViewer(emp, isHr) {
    const obj = emp.toObject ? emp.toObject() : { ...emp };
    if (!isHr) {
        delete obj.nic;
        delete obj.dob;
        delete obj.address;
        delete obj.emergencyContact;
        delete obj.resignationDetails;
        delete obj.employmentHistory;
        delete obj.remarks;
    }
    return obj;
}

function isHrUser(user) {
    if (!user) return false;
    return (
        ['Admin', 'SystemAdmin', 'OrgAdmin', 'HrOfficer'].includes(user.role) ||
        (['DepartmentHead', 'Manager', 'DeptHead'].includes(user.role) && user.department === 'Admin')
    );
}

// Helper endpoint for SL NIC parsing
router.post('/parse-nic', (req, res) => {
    const { nic } = req.body || {};
    const parsed = parseSriLankanNic(nic);
    if (!parsed.valid) {
        return res.status(400).json(parsed);
    }
    res.json(parsed);
});

// Directory list (HR gets full view, others get non-confidential directory fields)
router.get('/', async (req, res, next) => {
    try {
        const { department, status, branch, search, includeArchived, page = 1, limit = 50 } = req.query;
        const filter = {};
        if (includeArchived !== 'true') filter.isArchived = { $ne: true };
        if (department && department !== 'all') filter.department = department;
        if (status && status !== 'all') filter.employmentStatus = status;
        if (branch && branch !== 'all') filter.branchName = branch;

        if (search && String(search).trim()) {
            const rx = new RegExp(escapeRegex(String(search).trim()), 'i');
            filter.$or = [
                { fullName: rx },
                { nameWithInitials: rx },
                { employeeCode: rx },
                { designation: rx },
                ...(isHrUser(req.user) ? [{ nic: rx }, { email: rx }] : [])
            ];
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
        const skip = (pageNum - 1) * limitNum;

        const [totalRecords, rows] = await Promise.all([
            Employee.countDocuments(filter),
            Employee.find(filter)
                .populate('reportingManagerId', 'fullName employeeCode designation')
                .sort({ fullName: 1 })
                .skip(skip)
                .limit(limitNum)
                .lean()
        ]);

        const hr = isHrUser(req.user);
        res.json({
            data: rows.map((r) => sanitizeEmployeeForViewer(r, hr)),
            currentPage: pageNum,
            totalPages: Math.ceil(totalRecords / limitNum),
            totalRecords
        });
    } catch (err) {
        next(err);
    }
});

router.get('/:id', async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid employee id' });
        }
        const emp = await Employee.findById(req.params.id)
            .populate('reportingManagerId', 'fullName employeeCode designation')
            .populate('userId', 'username role status');
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const isSelf = req.user.employeeId && String(req.user.employeeId) === String(emp._id);
        const hr = isHrUser(req.user) || isSelf;
        res.json(sanitizeEmployeeForViewer(emp, hr));
    } catch (err) {
        next(err);
    }
});

// Create employee (HR only)
router.post('/', requireHrAccess, async (req, res, next) => {
    try {
        const body = req.body || {};
        const fullName = String(body.fullName || '').trim();
        if (!fullName) return res.status(400).json({ message: 'Full name is required' });

        const nic = body.nic ? String(body.nic).trim().toUpperCase() : undefined;
        const email = body.email ? String(body.email).trim().toLowerCase() : undefined;
        const employeeCode = body.employeeCode ? String(body.employeeCode).trim().toUpperCase() : undefined;

        if (nic) {
            const dupNic = await Employee.findOne({ nic }).lean();
            if (dupNic) return res.status(400).json({ message: `An employee with NIC ${nic} already exists` });
        }
        if (email) {
            const dupEmail = await Employee.findOne({ email }).lean();
            if (dupEmail) return res.status(400).json({ message: `An employee with email ${email} already exists` });
        }
        if (employeeCode) {
            const dupCode = await Employee.findOne({ employeeCode }).lean();
            if (dupCode) return res.status(400).json({ message: `Employee code ${employeeCode} already exists` });
        }

        // Optional NIC parsing assistance without overwriting explicit DOB/gender
        let dob = String(body.dob || '').trim();
        let gender = body.gender || '';
        if (nic && (!dob || !gender)) {
            const parsed = parseSriLankanNic(nic);
            if (parsed.valid) {
                if (!dob) dob = parsed.dob;
                if (!gender) gender = parsed.gender;
            }
        }

        const joiningDate = String(body.joiningDate || '').trim();
        const probationMonths = Number.isFinite(Number(body.probationMonths)) ? Number(body.probationMonths) : 6;
        let probationEndDate = String(body.probationEndDate || '').trim();
        if (!probationEndDate && joiningDate && probationMonths > 0) {
            const d = new Date(joiningDate);
            if (!Number.isNaN(d.getTime())) {
                d.setMonth(d.getMonth() + probationMonths);
                probationEndDate = d.toISOString().slice(0, 10);
            }
        }

        const created = await Employee.create({
            employeeCode: employeeCode || `EMP-${Date.now().toString().slice(-6)}`,
            fullName,
            nameWithInitials: String(body.nameWithInitials || '').trim(),
            nic,
            dob,
            gender,
            phone: String(body.phone || '').trim(),
            email,
            address: String(body.address || '').trim(),
            emergencyContact: body.emergencyContact || {},
            department: String(body.department || '').trim(),
            departmentId: body.departmentId && mongoose.isValidObjectId(body.departmentId) ? body.departmentId : null,
            branchName: String(body.branchName || '').trim(),
            designation: String(body.designation || '').trim(),
            reportingManagerId: body.reportingManagerId && mongoose.isValidObjectId(body.reportingManagerId) ? body.reportingManagerId : null,
            employmentType: body.employmentType || 'Probation',
            joiningDate,
            probationMonths,
            probationEndDate,
            employmentStatus: body.employmentStatus || 'Probation',
            remarks: String(body.remarks || '').trim(),
            employmentHistory: [
                {
                    action: 'Hired',
                    date: joiningDate || new Date().toISOString().slice(0, 10),
                    department: String(body.department || '').trim(),
                    designation: String(body.designation || '').trim(),
                    branchName: String(body.branchName || '').trim(),
                    remarks: 'Initial employee registration',
                    recordedBy: req.user.id
                }
            ]
        });

        await recordAudit({
            req,
            action: 'EMPLOYEE_CREATED',
            module: 'employees',
            resourceType: 'Employee',
            resourceId: created._id,
            summary: `Registered employee "${created.fullName}" (${created.employeeCode})`
        });

        res.status(201).json(created);
    } catch (err) {
        if (err.code === 11000) {
            return res.status(400).json({ message: 'Duplicate employee code, NIC, or email' });
        }
        next(err);
    }
});

// Update employee (HR only)
router.patch('/:id', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid employee id' });
        }
        const emp = await Employee.findById(req.params.id);
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        const body = req.body || {};
        const prevDept = emp.department;
        const prevDesignation = emp.designation;
        const prevStatus = emp.employmentStatus;

        const fields = [
            'fullName', 'nameWithInitials', 'profilePhotoUrl', 'dob', 'gender',
            'phone', 'address', 'department', 'branchName', 'designation',
            'employmentType', 'joiningDate', 'probationMonths', 'probationEndDate',
            'confirmationDate', 'employmentStatus', 'remarks', 'skills'
        ];
        for (const f of fields) {
            if (body[f] !== undefined) emp[f] = body[f];
        }
        if (body.nic !== undefined) {
            emp.nic = body.nic ? String(body.nic).trim().toUpperCase() : undefined;
        }
        if (body.email !== undefined) {
            emp.email = body.email ? String(body.email).trim().toLowerCase() : undefined;
        }
        if (body.emergencyContact && typeof body.emergencyContact === 'object') {
            emp.emergencyContact = { ...emp.emergencyContact?.toObject?.(), ...body.emergencyContact };
        }
        if (body.reportingManagerId !== undefined) {
            emp.reportingManagerId = body.reportingManagerId && mongoose.isValidObjectId(body.reportingManagerId)
                ? body.reportingManagerId
                : null;
        }
        if (body.userId !== undefined) {
            emp.userId = body.userId && mongoose.isValidObjectId(body.userId) ? body.userId : null;
        }

        // Record employment history on transfer/promotion/status change
        if (body.department !== undefined && body.department !== prevDept) {
            emp.employmentHistory.push({
                action: 'Transferred',
                date: new Date().toISOString().slice(0, 10),
                department: emp.department,
                designation: emp.designation,
                branchName: emp.branchName,
                remarks: body.historyRemark || `Transferred from ${prevDept || 'Unassigned'} to ${emp.department}`,
                recordedBy: req.user.id
            });
        } else if (body.designation !== undefined && body.designation !== prevDesignation) {
            emp.employmentHistory.push({
                action: 'Promoted',
                date: new Date().toISOString().slice(0, 10),
                department: emp.department,
                designation: emp.designation,
                branchName: emp.branchName,
                remarks: body.historyRemark || `Role changed from ${prevDesignation || '—'} to ${emp.designation}`,
                recordedBy: req.user.id
            });
        } else if (body.employmentStatus !== undefined && body.employmentStatus !== prevStatus) {
            emp.employmentHistory.push({
                action: emp.employmentStatus === 'Confirmed' ? 'Confirmed' : 'StatusChanged',
                date: new Date().toISOString().slice(0, 10),
                department: emp.department,
                designation: emp.designation,
                branchName: emp.branchName,
                remarks: body.historyRemark || `Status changed from ${prevStatus} to ${emp.employmentStatus}`,
                recordedBy: req.user.id
            });
        }

        await emp.save();

        await recordAudit({
            req,
            action: 'EMPLOYEE_UPDATED',
            module: 'employees',
            resourceType: 'Employee',
            resourceId: emp._id,
            summary: `Updated employee "${emp.fullName}"`
        });

        res.json(emp);
    } catch (err) {
        if (err.code === 11000) {
            return res.status(400).json({ message: 'Duplicate employee code, NIC, or email' });
        }
        next(err);
    }
});

// Archive / restore employee (never hard-deletes historical employee)
router.patch('/:id/archive', requireHrAccess, async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid employee id' });
        }
        const isArchived = req.body?.isArchived !== undefined ? Boolean(req.body.isArchived) : true;
        const emp = await Employee.findByIdAndUpdate(
            req.params.id,
            { $set: { isArchived, employmentStatus: isArchived ? 'Archived' : 'Confirmed' } },
            { returnDocument: 'after' }
        );
        if (!emp) return res.status(404).json({ message: 'Employee not found' });

        await recordAudit({
            req,
            action: isArchived ? 'EMPLOYEE_ARCHIVED' : 'EMPLOYEE_RESTORED',
            module: 'employees',
            resourceType: 'Employee',
            resourceId: emp._id,
            summary: `${isArchived ? 'Archived' : 'Restored'} employee "${emp.fullName}"`
        });

        res.json(emp);
    } catch (err) {
        next(err);
    }
});

// Controlled migration from legacy sheets (supports dryRun=true by default)
router.post('/migrate-legacy', requireSystemAdmin, async (req, res, next) => {
    try {
        const dryRun = req.body?.dryRun !== false;
        const [newEmps, insEmps, resEmps] = await Promise.all([
            NewEmployeeEntry.find().lean(),
            InsuranceEntry.find().lean(),
            ResignedEmployeeEntry.find().lean()
        ]);

        const summary = {
            dryRun,
            scanned: {
                newEmployees: newEmps.length,
                insurance: insEmps.length,
                resigned: resEmps.length
            },
            wouldCreate: 0,
            skippedDuplicates: 0,
            created: 0
        };

        const seenNics = new Set();
        const seenNames = new Set();
        const existingEmps = await Employee.find().select('nic fullName').lean();
        for (const e of existingEmps) {
            if (e.nic) seenNics.add(e.nic.toUpperCase());
            if (e.fullName) seenNames.add(e.fullName.trim().toLowerCase());
        }

        const toInsert = [];
        for (const ne of newEmps) {
            const name = String(ne.fullName || '').trim();
            const nic = String(ne.nic || '').trim().toUpperCase();
            if (!name) continue;
            if ((nic && seenNics.has(nic)) || seenNames.has(name.toLowerCase())) {
                summary.skippedDuplicates++;
                continue;
            }
            if (nic) seenNics.add(nic);
            seenNames.add(name.toLowerCase());
            toInsert.push({
                employeeCode: `MIG-${Date.now().toString().slice(-4)}-${toInsert.length + 1}`,
                fullName: name,
                nameWithInitials: ne.nameWithInitial || '',
                nic: nic || undefined,
                dob: ne.dob || '',
                department: ne.department || '',
                phone: ne.contactNo || '',
                employmentStatus: 'Confirmed',
                legacySource: { type: 'NewEmployeeEntry', sourceId: String(ne._id) }
            });
        }

        for (const re of resEmps) {
            const name = String(re.fullName || '').trim();
            if (!name || seenNames.has(name.toLowerCase())) {
                summary.skippedDuplicates++;
                continue;
            }
            seenNames.add(name.toLowerCase());
            toInsert.push({
                employeeCode: `MIG-${Date.now().toString().slice(-4)}-${toInsert.length + 1}`,
                fullName: name,
                department: re.department || '',
                employmentStatus: 'Resigned',
                legacySource: { type: 'ResignedEmployeeEntry', sourceId: String(re._id) }
            });
        }

        summary.wouldCreate = toInsert.length;
        if (!dryRun && toInsert.length > 0) {
            const inserted = await Employee.insertMany(toInsert, { ordered: false });
            summary.created = inserted.length;
        }

        res.json(summary);
    } catch (err) {
        next(err);
    }
});

module.exports = router;
