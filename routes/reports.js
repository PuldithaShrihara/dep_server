const express = require('express');
const Department = require('../models/Department');
const Plan = require('../models/Plan');
const Task = require('../models/Task');
const Employee = require('../models/Employee');
const HrTask = require('../models/HrTask');
const HrCompletion = require('../models/HrCompletion');
const { authMiddleware } = require('../middleware/auth');
const { canAccessHrConfidential } = require('../utils/roles');
const { getOrgScopeFilter } = require('../utils/orgScope');
const { calculatePlanStats } = require('../utils/planProgress');
const { generatePdfBuffer, generateExcelXmlBuffer } = require('../utils/documentExport');

const router = express.Router();

router.use(authMiddleware);

function escapeCsvCell(val) {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

router.get('/overview', async (req, res, next) => {
    try {
        const { department, branch, year } = req.query;
        const orgFilter = await getOrgScopeFilter(req);
        const deptFilter = req.user.department || (department && department !== 'all' ? department : null);

        const taskFilter = { ...orgFilter, isArchived: { $ne: true } };
        if (deptFilter) taskFilter.department = deptFilter;

        const todayIso = new Date().toISOString().slice(0, 10);
        const now = new Date();
        const targetYear = Number(year) || now.getFullYear();

        const [departments, allPlans, tasksTotal, tasksCompleted, tasksOverdue] = await Promise.all([
            Department.find({
                ...orgFilter,
                isArchived: { $ne: true },
                ...(deptFilter ? { name: deptFilter } : {}),
                ...(branch && branch !== 'all' ? { branchName: branch } : {})
            }).lean(),
            Plan.find({ ...orgFilter, isArchived: { $ne: true }, isTemplate: { $ne: true } }).lean(),
            Task.countDocuments(taskFilter),
            Task.countDocuments({ ...taskFilter, status: 'Completed' }),
            Task.countDocuments({ ...taskFilter, status: { $nin: ['Completed', 'Cancelled'] }, dueDate: { $ne: '', $lt: todayIso } })
        ]);

        // Department comparison & monthly trend analytics
        const deptComparison = departments.map((dept) => {
            const deptPlans = allPlans.filter((p) => String(p.department) === String(dept._id));
            let sumPct = 0;
            let overduePlansTasks = 0;
            for (const p of deptPlans) {
                const st = calculatePlanStats(p, dept.name);
                sumPct += st.percentage;
                overduePlansTasks += st.overdue;
            }
            return {
                departmentId: String(dept._id),
                departmentName: dept.name,
                branchName: dept.branchName || 'Head Office',
                planCount: deptPlans.length,
                completionPercent: deptPlans.length > 0 ? Math.round(sumPct / deptPlans.length) : 0,
                overdueTasks: overduePlansTasks
            };
        });

        // Employee workload distribution from common tasks
        const activeTasks = await Task.find({ ...taskFilter, status: { $nin: ['Completed', 'Cancelled'] } })
            .select('assigneeNames assignedEmployeeNames priority dueDate')
            .lean();
        const workloadMap = new Map();
        for (const t of activeTasks) {
            const names = [...(t.assigneeNames || []), ...(t.assignedEmployeeNames || [])];
            for (const n of names.length ? names : ['Unassigned']) {
                const cur = workloadMap.get(n) || { name: n, activeTasks: 0, overdue: 0 };
                cur.activeTasks += 1;
                if (t.dueDate && t.dueDate < todayIso) cur.overdue += 1;
                workloadMap.set(n, cur);
            }
        }

        let headcount = null;
        let hrPerformance = null;
        if (canAccessHrConfidential(req.user)) {
            const empMatch = { isArchived: { $ne: true } };
            if (branch && branch !== 'all') empMatch.branchName = branch;
            const empAgg = await Employee.aggregate([
                { $match: empMatch },
                { $group: { _id: { $ifNull: ['$employmentStatus', '$status'] }, count: { $sum: 1 } } }
            ]);
            headcount = empAgg.reduce((acc, row) => {
                acc[row._id || 'Active'] = row.count;
                return acc;
            }, {});

            const totalHrTasks = await HrTask.countDocuments({ isArchived: { $ne: true } });
            const curMonth = now.getMonth() + 1;
            const curMonthCompleted = await HrCompletion.countDocuments({ month: curMonth, year: targetYear });
            hrPerformance = {
                month: curMonth,
                year: targetYear,
                totalTasks: totalHrTasks,
                completedCount: curMonthCompleted,
                completionPercent: totalHrTasks > 0 ? Math.min(100, Math.round((curMonthCompleted / totalHrTasks) * 100)) : 0
            };
        }

        res.json({
            departmentsCount: departments.length,
            plansCount: allPlans.length,
            tasks: {
                total: tasksTotal,
                completed: tasksCompleted,
                overdue: tasksOverdue,
                completionRate: tasksTotal > 0 ? Math.round((tasksCompleted / tasksTotal) * 100) : 0
            },
            departmentComparison: deptComparison,
            employeeWorkload: Array.from(workloadMap.values()).sort((a, b) => b.activeTasks - a.activeTasks).slice(0, 15),
            headcount,
            hrPerformance
        });
    } catch (err) {
        next(err);
    }
});

// Permission-aware multi-format export (CSV, Excel XML, PDF)
router.get('/export', async (req, res, next) => {
    try {
        const { type = 'tasks', format = 'csv', department } = req.query;
        const orgFilter = await getOrgScopeFilter(req);
        const deptScope = req.user.department || (department && department !== 'all' ? department : null);
        const fmt = String(format).toLowerCase();

        let title = 'Tasks Report';
        let headers = [];
        let rows = [];

        if (type === 'employees') {
            if (!canAccessHrConfidential(req.user)) {
                return res.status(403).json({ message: 'HR authorization required to export employee records' });
            }
            const emps = await Employee.find({
                ...orgFilter,
                isArchived: { $ne: true },
                ...(deptScope ? { $or: [{ department: deptScope }, { departmentName: deptScope }] } : {})
            }).sort({ fullName: 1 }).lean();

            title = 'Employees Report';
            headers = ['EmployeeCode', 'FullName', 'Department', 'Designation', 'Status', 'JoiningDate', 'Email', 'Phone'];
            rows = emps.map((e) => [
                e.employeeCode || e.employeeId || '',
                e.fullName || '',
                e.department || e.departmentName || '',
                e.designation || '',
                e.employmentStatus || e.status || '',
                e.joiningDate || '',
                e.email || '',
                e.phone || ''
            ]);
        } else if (type === 'departments') {
            const depts = await Department.find({
                isArchived: { $ne: true },
                ...(deptScope ? { name: deptScope } : {})
            }).sort({ name: 1 }).lean();
            const plans = await Plan.find({ isArchived: { $ne: true } }).lean();
            title = 'Department Progress Report';
            headers = ['Department', 'Branch', 'PlansCount', 'AverageCompletion%'];
            rows = depts.map((d) => {
                const dp = plans.filter((p) => String(p.department) === String(d._id));
                const avg = dp.length ? Math.round(dp.reduce((s, p) => s + calculatePlanStats(p, d.name).percentage, 0) / dp.length) : 0;
                return [d.name, d.branchName || 'Head Office', dp.length, avg];
            });
        } else {
            const tasks = await Task.find({
                isArchived: { $ne: true },
                ...(deptScope ? { $or: [{ department: deptScope }, { departmentName: deptScope }] } : {})
            }).sort({ dueDate: 1 }).lean();

            title = 'Tasks Report';
            headers = ['Title', 'Department', 'Module', 'Priority', 'Status', 'DueDate', 'Progress'];
            rows = tasks.map((t) => [
                t.title || '',
                t.department || t.departmentName || '',
                t.module || '',
                t.priority || '',
                t.status || '',
                t.dueDate || '',
                `${t.progressPercent ?? t.progress ?? 0}%`
            ]);
        }

        const fileBase = `${type}-report`;

        if (fmt === 'excel' || fmt === 'xls' || fmt === 'xlsx') {
            const buf = generateExcelXmlBuffer({ sheetName: title, headers, rows });
            res.setHeader('Content-Type', 'application/vnd.ms-excel');
            res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.xls"`);
            return res.send(buf);
        }

        if (fmt === 'pdf') {
            const lines = [
                headers.join(' | '),
                '-'.repeat(80),
                ...rows.map((r) => r.map((c) => String(c ?? '')).join(' | '))
            ];
            const buf = generatePdfBuffer({
                title,
                subtitle: `Exported on ${new Date().toISOString().slice(0, 10)} | Rows: ${rows.length}`,
                lines
            });
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.pdf"`);
            return res.send(buf);
        }

        const csvLines = [headers.join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.csv"`);
        return res.send(csvLines.join('\n'));
    } catch (err) {
        next(err);
    }
});

module.exports = router;
module.exports.escapeCsvCell = escapeCsvCell;
