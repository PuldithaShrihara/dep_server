const ScheduledJob = require('../models/ScheduledJob');
const PlanTemplate = require('../models/PlanTemplate');
const Plan = require('../models/Plan');
const Task = require('../models/Task');
const Employee = require('../models/Employee');
const InsuranceEntry = require('../models/InsuranceEntry');
const User = require('../models/User');
const { createNotification } = require('./notificationService');

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];

const DEFAULT_JOBS = [
    {
        key: 'monthly_plan_rollover',
        name: 'Monthly Plan Rollover',
        description: 'Generates monthly department plans from active PlanTemplates without duplicating existing plans.',
        scheduleType: 'monthly',
        isEnabled: true
    },
    {
        key: 'overdue_task_monitor',
        name: 'Overdue Task & Escalation Monitor',
        description: 'Identifies overdue tasks and notifies assignees and responsible managers.',
        scheduleType: 'daily',
        isEnabled: true
    },
    {
        key: 'hr_lifecycle_alerts',
        name: 'HR Lifecycle & Probation Reminders',
        description: 'Checks verified employee records for upcoming probation completions, birthdays, and anniversaries.',
        scheduleType: 'daily',
        isEnabled: true
    },
    {
        key: 'weekly_management_summary',
        name: 'Weekly Management Summary',
        description: 'Prepares weekly summary notifications for administrators.',
        scheduleType: 'weekly',
        isEnabled: true
    }
];

async function ensureDefaultJobs() {
    for (const j of DEFAULT_JOBS) {
        await ScheduledJob.findOneAndUpdate(
            { key: j.key },
            { $setOnInsert: j },
            { upsert: true }
        );
    }
}

async function runJobByKey(key, { force = false } = {}) {
    await ensureDefaultJobs();
    const now = new Date();

    // Acquire DB lock (prevents concurrent multi-instance execution)
    const lockExpires = new Date(now.getTime() + 5 * 60 * 1000);
    const job = await ScheduledJob.findOneAndUpdate(
        {
            key,
            ...(force ? {} : { isEnabled: true }),
            $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }]
        },
        { $set: { lockUntil: lockExpires } },
        { returnDocument: 'after' }
    );

    if (!job) {
        return { key, status: 'Skipped', summary: 'Job is disabled or currently locked by another instance.' };
    }

    const startedAt = new Date();
    let status = 'Succeeded';
    let summary = '';
    let itemsProcessed = 0;
    let errorMsg = '';

    try {
        if (key === 'monthly_plan_rollover') {
            const monthName = MONTH_NAMES[now.getMonth()];
            const year = now.getFullYear();
            const templates = await PlanTemplate.find({ isActive: true }).lean();
            for (const tpl of templates) {
                const exists = await Plan.findOne({
                    department: tpl.departmentId,
                    month: monthName,
                    year
                }).lean();
                if (exists) continue;

                const title = (tpl.titlePattern || '{{department}} Monthly Plan — {{month}} {{year}}')
                    .replace(/\{\{department\}\}/g, tpl.departmentName)
                    .replace(/\{\{month\}\}/g, monthName)
                    .replace(/\{\{year\}\}/g, String(year));

                await Plan.create({
                    department: tpl.departmentId,
                    month: monthName,
                    year,
                    title,
                    description: tpl.description || '',
                    target: tpl.target || '',
                    status: 'Planned',
                    tasks: Array.isArray(tpl.defaultTasks) ? tpl.defaultTasks : []
                });
                itemsProcessed++;
            }
            summary = `Created ${itemsProcessed} monthly plan(s) from active templates for ${monthName} ${year}.`;
        } else if (key === 'overdue_task_monitor') {
            const todayIso = now.toISOString().slice(0, 10);
            const overdueTasks = await Task.find({
                isArchived: { $ne: true },
                status: { $nin: ['Completed', 'Cancelled'] },
                dueDate: { $ne: '', $lt: todayIso }
            }).limit(100).lean();

            for (const t of overdueTasks) {
                const recipients = new Set([
                    ...(t.assignedUserIds || []).map(String),
                    ...(t.responsibleManagerId ? [String(t.responsibleManagerId)] : [])
                ]);
                for (const uid of recipients) {
                    await createNotification({
                        recipientUserId: uid,
                        title: `Overdue Task: ${t.title}`,
                        message: `Task "${t.title}" (${t.department || 'General'}) was due on ${t.dueDate}.`,
                        category: 'task',
                        link: '/tasks',
                        dedupeKey: `overdue:${t._id}:${todayIso}`
                    });
                }
                itemsProcessed++;
            }
            summary = `Processed ${itemsProcessed} overdue task(s).`;
        } else if (key === 'hr_lifecycle_alerts') {
            const todayIso = now.toISOString().slice(0, 10);
            const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

            const probationEmployees = await Employee.find({
                isArchived: { $ne: true },
                employmentStatus: 'Probation',
                probationEndDate: { $gte: todayIso, $lte: in14Days }
            }).lean();

            const hrUsers = await User.find({
                status: 'Active',
                role: { $in: ['Admin', 'SystemAdmin', 'OrgAdmin', 'HrOfficer'] }
            }).select('_id').lean();

            for (const emp of probationEmployees) {
                for (const hr of hrUsers) {
                    await createNotification({
                        recipientUserId: hr._id,
                        title: `Probation Ending Soon: ${emp.fullName}`,
                        message: `${emp.fullName} (${emp.department || 'Unassigned'}) has probation ending on ${emp.probationEndDate}.`,
                        category: 'probation',
                        link: `/admin/hr/employees`,
                        dedupeKey: `probation:${emp._id}:${emp.probationEndDate}`
                    });
                }
                itemsProcessed++;
            }
            summary = `Checked HR lifecycle records; ${itemsProcessed} upcoming probation alert(s) processed.`;
        } else if (key === 'weekly_management_summary') {
            const [openTasks, completedTasks] = await Promise.all([
                Task.countDocuments({ isArchived: { $ne: true }, status: { $nin: ['Completed', 'Cancelled'] } }),
                Task.countDocuments({ isArchived: { $ne: true }, status: 'Completed' })
            ]);
            const admins = await User.find({
                status: 'Active',
                role: { $in: ['Admin', 'SystemAdmin', 'OrgAdmin'] }
            }).select('_id').lean();
            const weekKey = `${now.getFullYear()}-W${Math.ceil(now.getDate() / 7)}`;
            for (const a of admins) {
                await createNotification({
                    recipientUserId: a._id,
                    title: 'Weekly Management Summary',
                    message: `Active tasks: ${openTasks}, Completed tasks: ${completedTasks}.`,
                    category: 'system',
                    link: '/reports',
                    dedupeKey: `weekly-summary:${weekKey}`
                });
                itemsProcessed++;
            }
            summary = `Dispatched weekly summary to ${itemsProcessed} administrator(s).`;
        } else {
            summary = 'No handler registered for job key.';
        }

        job.retryCount = 0;
        job.lastRunAt = new Date();
    } catch (err) {
        status = 'Failed';
        errorMsg = err.message;
        summary = `Job failed: ${err.message}`;
        job.retryCount = (job.retryCount || 0) + 1;
    } finally {
        job.lockUntil = null;
        job.runHistory.unshift({
            startedAt,
            finishedAt: new Date(),
            status,
            summary,
            itemsProcessed,
            error: errorMsg
        });
        if (job.runHistory.length > 30) {
            job.runHistory = job.runHistory.slice(0, 30);
        }
        await job.save();
    }

    return { key, status, summary, itemsProcessed };
}

let schedulerTimer = null;

function startInProcessScheduler(intervalMs = 60 * 60 * 1000) {
    if (schedulerTimer) return;
    const ms = Math.max(60000, Number(process.env.AUTOMATION_TICK_INTERVAL_MS || intervalMs));
    schedulerTimer = setInterval(async () => {
        try {
            await ensureDefaultJobs();
            const jobs = await ScheduledJob.find({ isEnabled: true }).select('key').lean();
            for (const j of jobs) {
                await runJobByKey(j.key).catch((err) => {
                    console.warn(`[automation] Job ${j.key} error:`, err.message);
                });
            }
        } catch (err) {
            console.warn('[automation] Scheduler tick error:', err.message);
        }
    }, ms);
    if (typeof schedulerTimer.unref === 'function') {
        schedulerTimer.unref();
    }
}

function stopInProcessScheduler() {
    if (schedulerTimer) {
        clearInterval(schedulerTimer);
        schedulerTimer = null;
    }
}

module.exports = {
    ensureDefaultJobs,
    runJobByKey,
    DEFAULT_JOBS,
    startInProcessScheduler,
    stopInProcessScheduler
};
