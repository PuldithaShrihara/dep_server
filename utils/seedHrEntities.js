const HrMember = require('../models/HrMember');
const HrArea = require('../models/HrArea');
const HrTask = require('../models/HrTask');
const HrCompletion = require('../models/HrCompletion');
const { MEMBERS, AREAS } = require('./hrSeedData');

/**
 * Non-destructive HR entity initialization.
 * Preserves all historical HrArea, HrTask, custom HR tasks, and HrCompletion records.
 */
async function seedHrEntities() {
    // Upsert default HR members without deleting any custom/existing members
    for (const m of MEMBERS) {
        await HrMember.findOneAndUpdate(
            { name: m.name },
            { $setOnInsert: { role: m.role, sortOrder: m.sortOrder } },
            { upsert: true, returnDocument: 'after' }
        );
    }

    // One-time safe label normalization (non-destructive, preserves completions)
    await HrTask.updateMany(
        { label: 'AI finding candidates' },
        { $set: { label: 'finding candidates' } }
    );
    await HrTask.updateMany(
        { label: { $in: ['Personal file managing', 'Personal detail management'] } },
        { $set: { label: 'Personal file management' } }
    );
    await HrTask.updateMany(
        { label: 'Completing recruitment' },
        { $set: { label: 'Completing recruiments' } }
    );
    await HrArea.updateOne(
        { title: 'New Recruiments' },
        { $set: { title: 'New Employees', category: 'People & HR', frequency: 'Monthly' } }
    );

    // Upsert seed areas and tasks WITHOUT deleting any existing/custom areas, tasks, or completions
    let order = 0;
    for (const block of AREAS) {
        const area = await HrArea.findOneAndUpdate(
            { title: block.title },
            {
                $setOnInsert: {
                    category: block.category,
                    frequency: block.frequency,
                    sortOrder: order
                }
            },
            { upsert: true, returnDocument: 'after' }
        );
        order++;

        let tOrder = 0;
        for (const t of block.tasks) {
            await HrTask.findOneAndUpdate(
                { area: area._id, label: t.label },
                {
                    $setOnInsert: {
                        subLabel: t.subLabel || '',
                        sortOrder: tOrder
                    }
                },
                { upsert: true, returnDocument: 'after' }
            );
            tOrder++;
        }
    }

    console.log('✓ HR members, areas, and tasks initialized safely (historical & custom records preserved)');
    return { seeded: true };
}

/**
 * Upserts Recruitment tasks from seed (non-destructive).
 */
async function ensureRecruitmentTasksFromSeed() {
    const block = AREAS.find((a) => a.title === 'Recruitment');
    if (!block) return;
    const area = await HrArea.findOne({ title: 'Recruitment' });
    if (!area) return;

    const canonicalCompleting = 'Completing recruiments';
    const wrongCompleting = await HrTask.findOne({
        area: area._id,
        label: 'Completing recruitment'
    }).lean();
    const rightCompleting = await HrTask.findOne({
        area: area._id,
        label: canonicalCompleting
    }).lean();

    if (wrongCompleting && rightCompleting) {
        // Re-link any completion that doesn't conflict; never wipe data unnecessarily
        const wrongComps = await HrCompletion.find({ task: wrongCompleting._id }).lean();
        for (const c of wrongComps) {
            const exists = await HrCompletion.findOne({
                task: rightCompleting._id,
                month: c.month,
                year: c.year
            }).lean();
            if (!exists) {
                await HrCompletion.updateOne({ _id: c._id }, { $set: { task: rightCompleting._id } });
            }
        }
    } else if (wrongCompleting && !rightCompleting) {
        await HrTask.updateOne(
            { _id: wrongCompleting._id },
            { $set: { label: canonicalCompleting } }
        );
    }

    let tOrder = 0;
    for (const t of block.tasks) {
        await HrTask.findOneAndUpdate(
            { area: area._id, label: t.label },
            {
                $setOnInsert: {
                    subLabel: t.subLabel || '',
                    sortOrder: tOrder
                }
            },
            { upsert: true, returnDocument: 'after' }
        );
        tOrder++;
    }
}

module.exports = { seedHrEntities, ensureRecruitmentTasksFromSeed };
