const { migrateLegacyRdTasksToNested, isSubtaskComplete } = require('./rdTasks');

const MONTH_NAMES_LOWER = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
];

function monthToNumber(monthVal) {
    if (monthVal == null || monthVal === '') return null;
    const n = parseInt(String(monthVal).trim(), 10);
    if (!Number.isNaN(n) && n >= 1 && n <= 12) return n;
    const idx = MONTH_NAMES_LOWER.indexOf(String(monthVal).trim().toLowerCase());
    return idx !== -1 ? idx + 1 : null;
}

function numberToMonthName(num) {
    const n = parseInt(num, 10);
    if (!Number.isFinite(n) || n < 1 || n > 12) return '';
    const name = MONTH_NAMES_LOWER[n - 1];
    return name.charAt(0).toUpperCase() + name.slice(1);
}

function isCompletedStatus(status, doneFlag) {
    const st = String(status || '').toLowerCase().trim();
    return Boolean(doneFlag) || st === 'completed' || st === 'published' || st === 'done';
}

/**
 * Standardized plan completion calculation reused across Departments, Plans, and Reports.
 */
function calculatePlanStats(plan, departmentName) {
    if (!plan) return { percentage: 0, completed: 0, total: 0, overdue: 0 };

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const checkOverdue = (endDateStr, completed) => {
        if (completed || !endDateStr) return false;
        const normalized = String(endDateStr).trim().split(' ')[0].replace(/\//g, '-');
        const dt = new Date(normalized);
        if (Number.isNaN(dt.getTime())) return false;
        dt.setHours(23, 59, 59, 999);
        return today.getTime() > dt.getTime();
    };

    if (departmentName === 'R&D') {
        const mts = plan.rdMainTasks && plan.rdMainTasks.length > 0
            ? plan.rdMainTasks
            : migrateLegacyRdTasksToNested(plan.tasks || []);

        let total = 0;
        let completed = 0;
        let overdue = 0;

        for (const mt of mts) {
            const subs = (mt.subtasks || []).filter((s) => (s.title || '').trim() !== '');
            if (subs.length > 0) {
                total += subs.length;
                for (const s of subs) {
                    const done = isSubtaskComplete(s);
                    if (done) completed += 1;
                    if (checkOverdue(s.endDate, done)) overdue += 1;
                }
            } else if ((mt.title || '').trim() !== '') {
                total += 1;
                const done = isCompletedStatus(mt.status, mt.isDone);
                if (done) completed += 1;
                if (checkOverdue(mt.endDate, done)) overdue += 1;
            }
        }
        return {
            percentage: total === 0 ? 0 : Math.round((completed / total) * 100),
            completed,
            total,
            overdue
        };
    }

    if (departmentName === 'Marketing') {
        const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
        if (tasks.length === 0) return { percentage: 0, completed: 0, total: 0, overdue: 0 };

        const mainTasks = [];
        const mainIndices = [];
        tasks.forEach((t, idx) => {
            const isSub = !!t._isSubtask || (t.product === '' && (t.mediaType !== '' || t.mainGoal !== ''));
            if (isSub) return;
            const valid = (t.product && t.product.trim()) ||
                (t.mainGoal && t.mainGoal.trim()) ||
                (t.description && t.description.trim()) ||
                (t.marketingChannel && t.marketingChannel.trim()) ||
                (t.assets && t.assets.trim());
            if (valid) {
                mainTasks.push(t);
                mainIndices.push(idx);
            }
        });

        if (mainTasks.length === 0) return { percentage: 0, completed: 0, total: 0, overdue: 0 };

        let sumPct = 0;
        let completed = 0;
        let overdue = 0;

        mainTasks.forEach((t, i) => {
            const idx = mainIndices[i];
            const rowDone = isCompletedStatus(t.status, t.done);
            if (checkOverdue(t.endDate, rowDone)) overdue += 1;

            if (rowDone) {
                sumPct += 100;
                completed += 1;
                return;
            }

            let totalSub = 0;
            let doneSub = 0;
            for (let sidx = idx + 1; sidx < tasks.length; sidx++) {
                const st = tasks[sidx];
                const isSt = !!st._isSubtask || (st.product === '' && (st.mediaType !== '' || st.mainGoal !== ''));
                if (!isSt) break;
                totalSub++;
                const subDone = isCompletedStatus(st.status, st.done);
                if (subDone) doneSub++;
                if (checkOverdue(st.endDate, subDone)) overdue += 1;
            }
            if (totalSub > 0) {
                const pct = Math.round((doneSub / totalSub) * 100);
                sumPct += pct;
                if (pct === 100) completed += 1;
            }
        });

        return {
            percentage: Math.round(sumPct / mainTasks.length),
            completed,
            total: mainTasks.length,
            overdue
        };
    }

    const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
    const validTasks = tasks.filter((t) =>
        (t.product && t.product.trim()) ||
        (t.mainGoal && t.mainGoal.trim()) ||
        (t.description && t.description.trim()) ||
        (t.marketingChannel && t.marketingChannel.trim())
    );

    let completed = 0;
    let overdue = 0;
    for (const t of validTasks) {
        const done = isCompletedStatus(t.status, t.done);
        if (done) completed += 1;
        if (checkOverdue(t.endDate, done)) overdue += 1;
    }

    return {
        percentage: validTasks.length === 0 ? 0 : Math.round((completed / validTasks.length) * 100),
        completed,
        total: validTasks.length,
        overdue
    };
}

function calculatePlanPercentage(plan, departmentName) {
    return calculatePlanStats(plan, departmentName).percentage;
}

module.exports = {
    MONTH_NAMES_LOWER,
    monthToNumber,
    numberToMonthName,
    isCompletedStatus,
    calculatePlanStats,
    calculatePlanPercentage
};
