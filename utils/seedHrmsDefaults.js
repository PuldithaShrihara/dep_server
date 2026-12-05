const { LeaveType, Shift, PerformanceCycle } = require('../models/HrmsModels');

const DEFAULT_LEAVE_TYPES = [
    { name: 'Annual Leave', code: 'ANNUAL', annualEntitlement: 14, carryForwardAllowed: true, maxCarryForwardDays: 7, accrualRule: 'Annual Upfront', allowHalfDay: true, isPaid: true },
    { name: 'Casual Leave', code: 'CASUAL', annualEntitlement: 7, carryForwardAllowed: false, maxCarryForwardDays: 0, accrualRule: 'Annual Upfront', allowHalfDay: true, isPaid: true },
    { name: 'Medical Leave', code: 'MEDICAL', annualEntitlement: 7, carryForwardAllowed: false, maxCarryForwardDays: 0, accrualRule: 'Annual Upfront', allowHalfDay: true, isPaid: true, requiresDocument: true },
    { name: 'No-Pay Leave', code: 'NOPAY', annualEntitlement: 30, carryForwardAllowed: false, maxCarryForwardDays: 0, accrualRule: 'As Needed', allowHalfDay: true, isPaid: false }
];

async function seedHrmsDefaults() {
    for (const lt of DEFAULT_LEAVE_TYPES) {
        await LeaveType.updateOne(
            { code: lt.code },
            { $setOnInsert: lt },
            { upsert: true }
        );
    }

    const shiftCount = await Shift.countDocuments();
    if (shiftCount === 0) {
        await Shift.create({
            name: 'Standard Office Shift',
            startTime: '08:30',
            endTime: '17:00',
            graceMinutes: 15,
            standardHours: 8,
            isDefault: true
        });
    }

    const cycleCount = await PerformanceCycle.countDocuments();
    if (cycleCount === 0) {
        const year = new Date().getFullYear();
        await PerformanceCycle.create({
            name: `${year} Annual Performance Review`,
            periodStart: `${year}-01-01`,
            periodEnd: `${year}-12-31`,
            ratingScaleMax: 5,
            criteria: [
                { name: 'Job Knowledge & Execution', weight: 30, description: 'Quality and accuracy of core deliverables' },
                { name: 'Accountability & Reliability', weight: 25, description: 'Meeting commitments, deadlines, and ownership' },
                { name: 'Collaboration & Communication', weight: 25, description: 'Teamwork across departments and clarity' },
                { name: 'Initiative & Continuous Improvement', weight: 20, description: 'Proactive problem-solving and skill growth' }
            ],
            status: 'Active'
        });
    }
}

module.exports = { seedHrmsDefaults, DEFAULT_LEAVE_TYPES };
