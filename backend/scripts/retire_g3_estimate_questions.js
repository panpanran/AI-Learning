'use strict';

/**
 * Grade 3 has no estimation or rounding.
 * Renames the three active "比较排序与估算" knowledge points to compare/order,
 * and retires G3 math questions whose stem asks the student to estimate or round.
 *
 * Usage (from backend/): node scripts/retire_g3_estimate_questions.js [--dry-run]
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });
const { Pool } = require('pg');
const { isEstimateOrRoundingQuestion } = require('../lib/stemPolicy');

const dryRun = process.argv.includes('--dry-run');
const pool = new Pool({ connectionString: process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING });

async function main() {
    const kps = await pool.query(
        `SELECT kp.id, kp.name_cn, kp.name_en, kp.description
         FROM knowledge_points kp
         JOIN grade_subjects gs ON gs.id = kp.grade_subject_id
         JOIN grades g ON g.id = gs.grade_id
         JOIN subjects s ON s.id = gs.subject_id
         WHERE s.code = 'math' AND g.code = 'G3'
           AND kp.name_cn LIKE '%比较排序与估算%'`,
    );
    for (const kp of kps.rows) {
        const nameCn = String(kp.name_cn).replace('比较排序与估算', '比较与排序');
        const nameEn = String(kp.name_en || '').replace(' & estimate', '');
        let description = String(kp.description || '');
        description = description.replace('、估算与检验', '').replace('估算与检验', '');
        if (!/不要出估算/.test(description)) {
            description = `${description.replace(/。$/, '')}。不要出估算或四舍五入。`;
        }
        console.log(`rename ${kp.id}: ${kp.name_cn} -> ${nameCn}`);
        if (!dryRun) {
            await pool.query(
                `UPDATE knowledge_points
                 SET name_cn = $2, name_en = $3, description = $4
                 WHERE id = $1`,
                [kp.id, nameCn, nameEn, description],
            );
        }
    }

    const questions = await pool.query(
        `SELECT q.id, q.content_en, q.content_cn, q.metadata
         FROM questions q
         JOIN knowledge_points kp ON kp.id = q.knowledge_point_id
         JOIN grade_subjects gs ON gs.id = kp.grade_subject_id
         JOIN grades g ON g.id = gs.grade_id
         JOIN subjects s ON s.id = gs.subject_id
         WHERE s.code = 'math' AND g.code = 'G3'
           AND q.retired_at IS NULL
           AND (
             COALESCE(q.content_en, '') ILIKE '%estimat%'
             OR COALESCE(q.content_en, '') ILIKE '%rounding%'
             OR COALESCE(q.content_en, '') ILIKE '%nearest hundred%'
             OR COALESCE(q.content_en, '') ILIKE '%nearest ten%'
             OR COALESCE(q.content_en, '') ILIKE '%nearest thousand%'
             OR COALESCE(q.content_cn, '') LIKE '%估算%'
             OR COALESCE(q.content_cn, '') LIKE '%四舍五入%'
             OR COALESCE(q.metadata->>'context', '') ILIKE '%estimat%'
             OR COALESCE(q.metadata->>'context', '') ILIKE '%rounding%'
           )`,
    );
    const ids = questions.rows
        .filter((row) => isEstimateOrRoundingQuestion(row))
        .map((row) => row.id);
    console.log(`retire ${ids.length} of ${questions.rows.length} candidates`);
    if (!dryRun && ids.length) {
        const updated = await pool.query(
            `UPDATE questions
             SET retired_at = NOW(),
                 retired_reason = 'g3-no-estimate-rounding'
             WHERE id = ANY($1::int[]) AND retired_at IS NULL
             RETURNING id`,
            [ids],
        );
        console.log(`retired ${updated.rowCount}`);
    }
}

main()
    .catch((err) => {
        console.error(err.message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
