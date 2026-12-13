'use strict';

/**
 * One-time corrections for questions students reported.
 * Safe to re-run: each row is set to the corrected text.
 *
 *   node scripts/fix_reported_questions.js
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });
const { Pool } = require('pg');
const { contentOptionsHash } = require('../lib/questionIntegrity');
const { rescoreHistoryForQuestion } = require('../lib/userFeedbackTriage');

const pool = new Pool({
    connectionString: process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING,
});

function meta(base, extra) {
    const src = base && typeof base === 'object' ? base : {};
    return { ...src, ...extra };
}

const PATCHES = [
    {
        id: 3796,
        unretire: true,
        note: 'bar chart for January 10, March 25, May 40, July 60',
        apply(row) {
            return {
                metadata: meta(row.metadata, {
                    chart: {
                        type: 'bar',
                        labels: ['January', 'March', 'May', 'July'],
                        values: [10, 25, 40, 60],
                        title: 'Values by month',
                    },
                }),
            };
        },
    },
    {
        id: 3800,
        unretire: true,
        note: 'ask only how many each child gets when the shares must be equal',
        apply() {
            return {
                content_en: '23 apples are shared among 4 children so that each child gets the same number of whole apples. Leftover apples are not given out. How many apples does each child get?',
                content_cn: '把 23 个苹果分给 4 个小朋友，每人分到的个数必须相同，剩下的不分出去。每人分到几个苹果？',
                explanation_en: '23 ÷ 4 = 5 remainder 3. Each child gets 5 whole apples. The 3 leftover apples are not given out, so it is not the case that some children get 6.',
                explanation_cn: '23 ÷ 4 = 5 余 3。每人分到 5 个整苹果，剩下的 3 个不分出去，所以不是有人 5 个、有人 6 个。',
            };
        },
    },
    {
        id: 3353,
        note: '498 × 23 to the nearest ten is 500 × 20 = 10000',
        apply() {
            return {
                answer_en: '10000',
                answer_cn: '10000',
                explanation_en: 'Round 498 to 500 and 23 to 20. 500 × 20 = 10,000.',
                explanation_cn: '498 四舍五入到 500，23 四舍五入到 20。500 × 20 = 10000。',
            };
        },
    },
    {
        id: 3420,
        note: 'rainfall bar chart for Jan-Apr',
        apply(row) {
            return {
                metadata: meta(row.metadata, {
                    chart: {
                        type: 'bar',
                        labels: ['Jan', 'Feb', 'Mar', 'Apr'],
                        values: [30, 50, 70, 60],
                        title: 'Monthly rainfall',
                        yLabel: 'mm',
                    },
                }),
            };
        },
    },
    {
        id: 3327,
        note: '490 × 60 = 29400, closest option is 30000',
        apply() {
            return {
                answer_en: '30000',
                answer_cn: '30000',
                explanation_en: '487 rounds to 490 and 63 rounds to 60. 490 × 60 = 29,400. Among the choices, 30,000 is closest.',
                explanation_cn: '487 约为 490，63 约为 60。490 × 60 = 29400。选项里最接近的是 30000。',
            };
        },
    },
    {
        id: 3276,
        note: '9:15 + 45 minutes is 10:00, not 1000',
        apply() {
            return {
                answer_en: '10:00',
                answer_cn: '10:00',
                explanation_en: '9:15 plus 45 minutes is 10:00.',
                explanation_cn: '9:15 加 45 分钟是 10:00。',
            };
        },
    },
    {
        id: 3189,
        note: 'thousands digits are all 4; 4762 wins on the tens digit',
        apply() {
            return {
                explanation_en: 'All four numbers have thousands digit 4. 4,762 and 4,726 both have hundreds digit 7, which is greater than 6. Between those two, 4,762 has tens digit 6 and 4,726 has tens digit 2, so 4,762 is greatest.',
                explanation_cn: '四个数的千位都是 4。4,762 和 4,726 的百位都是 7，比另外两个的 6 大。再比十位：4,762 的十位是 6，4,726 的十位是 2，所以 4,762 最大。',
            };
        },
    },
    {
        id: 3175,
        note: '500 + 300 - 1 = 799, not 801',
        apply() {
            return {
                answer_en: 'Add 400 + 200 then add 201',
                answer_cn: '先算400 + 200再加201',
                explanation_en: '499 + 302 = 801. Split 499 into 400 + 99 and 302 into 200 + 102. Then 99 + 102 = 201, and 400 + 200 + 201 = 801. Adding 500 + 300 and then subtracting 1 gives 799, which is not 801.',
                explanation_cn: '499 + 302 = 801。把 499 分成 400 和 99，把 302 分成 200 和 102，99 + 102 = 201，所以 400 + 200 + 201 = 801。先算 500 + 300 再减 1 得到 799，不等于 801。',
            };
        },
    },
    {
        id: 3170,
        note: 'replace 4/10 so it is no longer the same value as 2/5',
        apply(row) {
            const options = {
                en: ['2/5', '1/5', '4/6', '6/10'],
                zh: ['2/5', '1/5', '4/6', '6/10'],
            };
            return {
                options,
                explanation_en: 'There are 4 red cards out of 10, which is 4/10 = 2/5. 1/5 would be only 2 red cards out of 10.',
                explanation_cn: '10 张牌里有 4 张红牌，概率是 4/10 = 2/5。1/5 表示 10 张里只有 2 张红牌。',
            };
        },
    },
    {
        id: 3169,
        unretire: true,
        note: 'ask only for the exact quotient',
        apply() {
            return {
                content_en: 'What is the whole-number quotient of 689 ÷ 32? Do not round.',
                content_cn: '689 ÷ 32 的整数商是多少？不要四舍五入。',
                explanation_en: '689 ÷ 32 = 21 remainder 17, so the whole-number quotient is 21. An estimate such as 690 ÷ 30 ≈ 23 is not the exact quotient.',
                explanation_cn: '689 ÷ 32 = 21 余 17，整数商是 21。690 ÷ 30 ≈ 23 只是估算，不是准确商。',
            };
        },
    },
    {
        id: 3111,
        note: 'say nearest hundred so 476 + 529 is 1000',
        apply() {
            return {
                content_en: 'Estimate the sum of 476 + 529 by rounding each number to the nearest hundred.',
                content_cn: '把 476 和 529 分别四舍五入到最近的百，估算它们的和。',
                explanation_en: 'To the nearest hundred, look at the tens digit. 476 has tens digit 7, so it rounds up to 500. 529 has tens digit 2, so it rounds down to 500. 500 + 500 = 1,000.',
                explanation_cn: '四舍五入到百位时看十位。476 的十位是 7，进到 500；529 的十位是 2，舍到 500。500 + 500 = 1000。',
            };
        },
    },
    {
        id: 3469,
        note: 'ask for the largest whole number in the range',
        apply() {
            return {
                content_en: 'What is the largest whole number that is greater than 5,678 and less than 5,700?',
                content_cn: '比 5,678 大、比 5,700 小的整数里，最大的是多少？',
                answer_en: '5699',
                answer_cn: '5699',
                explanation_en: 'The whole numbers that fit are 5,679 through 5,699. The largest is 5,699.',
                explanation_cn: '符合条件的整数是 5679 到 5699，最大的是 5699。',
            };
        },
    },
    {
        id: 3590,
        note: 'ask for how many tens, not the tens digit',
        apply() {
            return {
                content_en: 'How many groups of 10 are there in 350? This asks for 350 ÷ 10, not the tens digit.',
                content_cn: '350 里面一共有多少个十？问的是 350 ÷ 10，不是十位上的数字。',
                explanation_en: '350 ÷ 10 = 35, so there are 35 groups of ten. The tens digit is 5, which is a different question.',
                explanation_cn: '350 ÷ 10 = 35，所以一共有 35 个十。十位上的数字是 5，那是另一个问题。',
            };
        },
    },
    {
        id: 3503,
        note: 'one sentence uses clearly richer words',
        apply() {
            return {
                options: {
                    en: ['The big dog runs fast.', 'The enormous hound sprints swiftly.', 'The dog runs.', 'Dog runs fast.'],
                    zh: ['那只大狗跑得快。', '那只巨大的猎犬飞快地奔驰。', '狗跑。', '狗跑得快。'],
                },
                answer_en: 'The enormous hound sprints swiftly.',
                answer_cn: '那只巨大的猎犬飞快地奔驰。',
                explanation_en: 'Enormous, hound, sprints, and swiftly are more varied than repeating simple words like big and fast.',
                explanation_cn: '巨大、猎犬、奔驰、飞快用了更丰富的词，而不是反复使用大、跑、快这类简单词。',
            };
        },
    },
    {
        id: 3257,
        note: 'only one strategy equals 368 + 457',
        apply() {
            return {
                options: {
                    en: [
                        'Add 368 + 400 then add 57',
                        'Add 368 + 400 then add 47',
                        'Add 368 + 500 then subtract 33',
                        'Add 368 + 60 then add 387',
                    ],
                    zh: [
                        '先算368加400再加57',
                        '先算368加400再加47',
                        '先算368加500再减33',
                        '先算368加60再加387',
                    ],
                },
                explanation_en: '457 = 400 + 57, so 368 + 400 + 57 = 825. The other splits do not add up to 457.',
                explanation_cn: '457 = 400 + 57，所以 368 + 400 + 57 = 825。其余拆法加起来都不是 457。',
            };
        },
    },
    {
        id: 3601,
        note: 'only one strategy equals 29 + 31',
        apply() {
            return {
                options: {
                    en: [
                        'Add 30 + 30 then subtract 1',
                        'Add 20 + 30 then add 9',
                        'Add 29 + 30 then add 1',
                        'Add 30 + 31 then subtract 2',
                    ],
                    zh: [
                        '先加30加30再减1',
                        '先加20加30再加9',
                        '先加29加30再加1',
                        '先加30加31再减2',
                    ],
                },
                explanation_en: '29 + 31 = 60. Add 29 + 30, then add 1: 59 + 1 = 60. Add 30 + 30 then subtract 1 gives 59, not 60.',
                explanation_cn: '29 + 31 = 60。先算 29 + 30 = 59，再加 1 得 60。先算 30 + 30 再减 1 得 59，不是 60。',
            };
        },
    },
    {
        id: 2813,
        note: 'nearest hundred, so the sum is 6400 rather than 6000',
        apply() {
            return {
                content_en: 'Estimate the sum of 2,998 and 3,401 by rounding each number to the nearest hundred.',
                content_cn: '把 2998 和 3401 分别四舍五入到最近的百，估算它们的和。',
                explanation_en: '2,998 is closer to 3,000 than to 2,900. 3,401 is closer to 3,400 than to 3,500. 3,000 + 3,400 = 6,400. Rounding both to the nearest thousand would give 6,000, which is a different estimate.',
                explanation_cn: '2998 更接近 3000，3401 更接近 3400。3000 + 3400 = 6400。如果都四舍五入到千位，会得到 6000，那是另一种估算。',
            };
        },
    },
    {
        id: 3350,
        note: 'the three numbers are the temperatures, and the mean is rounded to a tenth',
        apply() {
            return {
                content_en: 'The temperatures on three days were 22°C, 25°C, and 20°C. What is the mean temperature, rounded to the nearest tenth of a degree?',
                content_cn: '三天的气温分别是 22°C、25°C 和 20°C。平均气温是多少摄氏度？四舍五入保留一位小数。',
                explanation_en: '(22 + 25 + 20) = 67, and 67 ÷ 3 = 22.333…, which rounds to 22.3°C.',
                explanation_cn: '22 + 25 + 20 = 67，67 ÷ 3 = 22.333…，四舍五入到一位小数是 22.3°C。',
            };
        },
    },
    {
        id: 3443,
        note: 'replace joke distractors with real place-value mistakes',
        apply() {
            return {
                options: {
                    en: [
                        'Add the hundreds: 5 hundreds + 3 hundreds = 800',
                        'Add 5 + 3 and call the sum 8',
                        'Multiply 500 by 300',
                        'Subtract 300 from 500',
                    ],
                    zh: [
                        '把百位相加：5个百加3个百等于800',
                        '把5加3，和是8',
                        '用500乘300',
                        '用500减300',
                    ],
                },
                answer_en: 'Add the hundreds: 5 hundreds + 3 hundreds = 800',
                answer_cn: '把百位相加：5个百加3个百等于800',
                explanation_en: '5 hundreds + 3 hundreds = 8 hundreds = 800. Adding 5 + 3 and stopping at 8 forgets that these digits are hundreds.',
                explanation_cn: '5 个百加 3 个百是 8 个百，等于 800。只把 5 和 3 加成就停在 8，是忘了这两个数字在百位。',
            };
        },
    },
    {
        id: 3223,
        note: 'say that 20696 is the exact product and 20000 is the estimate',
        apply() {
            return {
                explanation_en: 'Round 398 to 400 and 52 to 50. The estimate is 400 × 50 = 20,000. The exact product 398 × 52 = 20,696 is not what the estimate asks for.',
                explanation_cn: '398 约为 400，52 约为 50，估算是 400 × 50 = 20000。准确乘积 398 × 52 = 20696，不是这道估算题要的答案。',
            };
        },
    },
    {
        id: 2858,
        note: 'ask for 45 × 9, which is 405',
        apply() {
            return {
                content_en: 'What is 45 × 9?',
                content_cn: '45 × 9 等于多少？',
                explanation_en: '45 × 9 = 405.',
                explanation_cn: '45 × 9 = 405。',
            };
        },
    },
];

function changed(before, after, key) {
    return JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null);
}

async function applyPatch(patch) {
    const cur = await pool.query(
        `SELECT id, content_cn, content_en, answer_cn, answer_en, explanation_cn, explanation_en,
                options, metadata, content_options_hash
         FROM questions WHERE id = $1`,
        [patch.id]
    );
    const row = cur.rows[0];
    if (!row) {
        console.log(`skip ${patch.id}: not in the bank`);
        return;
    }
    const next = { ...row, ...patch.apply(row) };
    const fields = [];
    const params = [];
    for (const key of ['content_cn', 'content_en', 'answer_cn', 'answer_en', 'explanation_cn', 'explanation_en']) {
        if (changed(row, next, key)) {
            params.push(next[key]);
            fields.push(`${key} = $${params.length}`);
        }
    }
    if (changed(row, next, 'options')) {
        params.push(next.options == null ? null : JSON.stringify(next.options));
        fields.push(`options = $${params.length}::jsonb`);
    }
    if (changed(row, next, 'metadata')) {
        params.push(next.metadata == null ? null : JSON.stringify(next.metadata));
        fields.push(`metadata = $${params.length}::jsonb`);
    }
    const hash = contentOptionsHash(next);
    if (hash !== row.content_options_hash) {
        const clash = await pool.query(
            `SELECT id FROM questions WHERE content_options_hash = $1 AND id <> $2 LIMIT 1`,
            [hash, patch.id]
        );
        if (clash.rows.length) {
            console.log(`skip hash for ${patch.id}: collides with question ${clash.rows[0].id}`);
        } else {
            params.push(hash);
            fields.push(`content_options_hash = $${params.length}`);
        }
    }
    if (patch.unretire) {
        fields.push('retired_at = NULL');
        fields.push('retired_reason = NULL');
        fields.push('retired_by_feedback_id = NULL');
    }
    if (!fields.length) {
        console.log(`unchanged ${patch.id}: ${patch.note}`);
        return;
    }
    params.push(patch.id);
    await pool.query(`UPDATE questions SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
    let rescore = null;
    if (changed(row, next, 'answer_cn') || changed(row, next, 'answer_en')) {
        rescore = await rescoreHistoryForQuestion(pool, patch.id);
    }
    console.log(`updated ${patch.id}: ${patch.note}${rescore ? `; history rescored ${rescore.updated}` : ''}`);
}

(async () => {
    for (const patch of PATCHES) {
        await applyPatch(patch);
    }
    await pool.end();
})().catch(async (err) => {
    console.error(err.message || err);
    try { await pool.end(); } catch { /* ignore */ }
    process.exit(1);
});
