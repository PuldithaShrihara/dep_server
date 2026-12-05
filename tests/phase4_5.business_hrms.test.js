process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-phase45-key-32-chars-min';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const { injectRequest } = require('./httpTestHelper');
const { createApp } = require('../app');
const User = require('../models/User');
const Organization = require('../models/Organization');
const Employee = require('../models/Employee');
const {
    generatePdfBuffer,
    generateDocxBuffer,
    generateExcelXmlBuffer
} = require('../utils/documentExport');
const {
    calculateWorkingLeaveDays,
    calculateAttendanceMetrics,
    addMonthsIso
} = require('../services/hrmsWorkflowService');
const { OffboardingRecord } = require('../models/HrmsModels');

describe('Phases 3.6/3.7, 4 & 5 — Document Export, Business Modules & HRMS Workflows', () => {
    let app;
    const orig = {};
    const makeId = () => new mongoose.Types.ObjectId();

    const adminUser = { _id: makeId(), username: 'sadmin', role: 'Admin', department: null, status: 'Active', tokenVersion: 0 };
    const hrUser = { _id: makeId(), username: 'hrofficer', role: 'HrOfficer', department: 'Admin', status: 'Active', tokenVersion: 0 };
    const mktUser = { _id: makeId(), username: 'mkthead', role: 'DepartmentHead', department: 'Marketing', status: 'Active', tokenVersion: 0 };
    const empId = makeId();
    const otherEmpId = makeId();
    const empUser = { _id: makeId(), username: 'emp1', role: 'Employee', department: 'Finance', employeeId: empId, status: 'Active', tokenVersion: 0 };
    const readOnlyUser = { _id: makeId(), username: 'viewer', role: 'User', department: null, status: 'Active', tokenVersion: 0 };

    const allUsers = [adminUser, hrUser, mktUser, empUser, readOnlyUser];
    const sign = (u) => jwt.sign({ id: u._id, role: u.role, department: u.department, tv: u.tokenVersion }, process.env.JWT_SECRET, { expiresIn: '1h' });

    before(() => {
        orig.UserFindById = User.findById;
        orig.OrgFindOne = Organization.findOne;
        orig.EmpFindById = Employee.findById;

        User.findById = (id) => {
            const found = allUsers.find((u) => String(u._id) === String(id)) || null;
            const chain = {
                select() { return chain; },
                populate() { return Promise.resolve(found); },
                then(resolve) { return Promise.resolve(found).then(resolve); }
            };
            return chain;
        };

        Organization.findOne = () => ({
            select: () => ({
                lean: async () => ({
                    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
                    holidays: [{ date: '2026-05-01', name: 'May Day' }]
                })
            })
        });

        Employee.findById = (id) => {
            const doc = String(id) === String(empId)
                ? { _id: empId, fullName: 'Nimal Perera', department: 'Finance', remarks: 'Confidential HR note' }
                : (String(id) === String(otherEmpId) ? { _id: otherEmpId, fullName: 'Kamal Silva', department: 'Marketing' } : null);
            const chain = {
                populate() { return chain; },
                select() { return chain; },
                lean: async () => doc,
                then: (resolve) => Promise.resolve(doc).then(resolve)
            };
            return chain;
        };

        app = createApp();
    });

    after(() => {
        User.findById = orig.UserFindById;
        Organization.findOne = orig.OrgFindOne;
        Employee.findById = orig.EmpFindById;
    });

    it('3.6 & 3.7 Pure-JS PDF, DOCX, and Excel generators output valid magic-byte documents', () => {
        const pdf = generatePdfBuffer({ title: 'Appointment Letter', html: '<h1>Appointment</h1><p>Welcome Nimal!</p>' });
        assert.ok(Buffer.isBuffer(pdf));
        assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-');
        assert.ok(pdf.toString('utf8').includes('%%EOF'));

        const docx = generateDocxBuffer({ title: 'Service Letter', html: '<p>Certified service.</p>' });
        assert.ok(Buffer.isBuffer(docx));
        assert.equal(docx.subarray(0, 4).toString('hex'), '504b0304'); // valid ZIP/OOXML header

        const xls = generateExcelXmlBuffer({ sheetName: 'Employees', headers: ['Code', 'Name'], rows: [['EMP-1', 'Nimal']] });
        assert.ok(xls.toString('utf8').includes('<Workbook'));
        assert.ok(xls.toString('utf8').includes('Nimal'));
    });

    it('4.3 Marketing & 4.6 R&D enforce department isolation and read-only blocking', async () => {
        const viewerRes = await injectRequest(app, {
            method: 'POST', url: '/api/marketing/clients',
            headers: { Authorization: `Bearer ${sign(readOnlyUser)}` },
            body: { companyName: 'Test Brand' }
        });
        assert.equal(viewerRes.status, 403);

        const mktToRd = await injectRequest(app, {
            method: 'POST', url: '/api/rnd/projects',
            headers: { Authorization: `Bearer ${sign(mktUser)}` },
            body: { name: 'Unauthorized R&D Project' }
        });
        assert.equal(mktToRd.status, 403);
    });

    it('5.5 Leave working-day calculation excludes weekends & configured organization holidays', async () => {
        // 2026-04-30 (Thu) to 2026-05-04 (Mon): Thu=1, Fri(May Day holiday)=0, Sat=0, Sun=0, Mon=1 => 2 days
        const days = await calculateWorkingLeaveDays('2026-04-30', '2026-05-04', false);
        assert.equal(days, 2);

        const half = await calculateWorkingLeaveDays('2026-05-04', '2026-05-04', true);
        assert.equal(half, 0.5);
    });

    it('5.6 Attendance calculation computes working hours, late arrival, early departure & overtime accurately', () => {
        const onTimeOt = calculateAttendanceMetrics('08:30', '18:30', { startTime: '08:30', endTime: '17:00', graceMinutes: 15, standardHours: 8 });
        assert.equal(onTimeOt.status, 'Present');
        assert.equal(onTimeOt.workingHours, 10);
        assert.equal(onTimeOt.overtimeHours, 2);
        assert.equal(onTimeOt.lateMinutes, 0);

        const lateEarly = calculateAttendanceMetrics('09:05', '16:30', { startTime: '08:30', endTime: '17:00', graceMinutes: 15, standardHours: 8 });
        assert.equal(lateEarly.status, 'Late');
        assert.equal(lateEarly.lateMinutes, 35);
        assert.equal(lateEarly.earlyDepartureMinutes, 30);
        assert.equal(lateEarly.overtimeHours, 0);
    });

    it('5.2 Employee 360 Profile blocks unauthorized cross-employee access', async () => {
        const res = await injectRequest(app, {
            method: 'GET', url: `/api/hrms/employees/${otherEmpId}/profile`,
            headers: { Authorization: `Bearer ${sign(empUser)}` }
        });
        assert.equal(res.status, 403);
    });

    it('5.1 & 5.15 HR Dashboard & HR Reports require HR authorization', async () => {
        const dashDenied = await injectRequest(app, {
            method: 'GET', url: '/api/hrms/dashboard',
            headers: { Authorization: `Bearer ${sign(mktUser)}` }
        });
        assert.equal(dashDenied.status, 403);

        const repDenied = await injectRequest(app, {
            method: 'GET', url: '/api/hrms/reports',
            headers: { Authorization: `Bearer ${sign(readOnlyUser)}` }
        });
        assert.equal(repDenied.status, 403);
    });

    it('5.6 Biometric adapter contract honestly reports readiness without claiming fake live hardware', async () => {
        const res = await injectRequest(app, {
            method: 'GET', url: '/api/attendance/biometric-status',
            headers: { Authorization: `Bearer ${sign(hrUser)}` }
        });
        assert.equal(res.status, 200);
        assert.equal(res.body.connected, false);
        assert.equal(res.body.status, 'ready_for_integration');
    });

    it('5.10 Initiating resignation does NOT immediately deactivate employee user account', async () => {
        const origOffCreate = OffboardingRecord.create;
        const origUserUpdate = User.findByIdAndUpdate;
        let userDeactivated = false;

        User.findByIdAndUpdate = async () => { userDeactivated = true; };
        OffboardingRecord.create = async (doc) => ({ ...doc, _id: makeId() });

        try {
            const res = await injectRequest(app, {
                method: 'POST', url: '/api/offboarding',
                headers: { Authorization: `Bearer ${sign(hrUser)}` },
                body: { employeeId: String(empId), resignationDate: '2026-12-05', finalWorkingDate: '2027-01-04', reason: 'Career growth' }
            });
            assert.equal(res.status, 201);
            assert.equal(res.body.approvalStatus, 'Pending Approval');
            assert.equal(userDeactivated, false);
        } finally {
            OffboardingRecord.create = origOffCreate;
            User.findByIdAndUpdate = origUserUpdate;
        }
    });

    it('5.8 Probation helper adds months accurately', () => {
        assert.equal(addMonthsIso('2026-01-15', 6), '2026-07-15');
    });
});
