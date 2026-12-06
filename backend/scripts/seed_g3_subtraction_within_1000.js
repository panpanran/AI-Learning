/*
  FS-20261206-g3-subtraction-within-1000
  Upsert one active G3 math knowledge point: 1000以内的减法

  Usage (from backend/):
    node scripts/seed_g3_subtraction_within_1000.js --dry-run
    node scripts/seed_g3_subtraction_within_1000.js
*/
'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });
const { Pool } = require('pg');

const MARKER = 'FS-20261206-g3-subtraction-within-1000';
const KP_CN = '1000以内的减法';
const KP_EN = 'Subtraction within 1000';
const DESC = `${MARKER} Subtraction only, shown as a vertical column with a minus sign. Both numbers are whole numbers from 0 through 1000, the first is greater than or equal to the second, and the result is exact. metadata.type is subtraction. Do not write an addition column.`;

function parseArgs(argv) {
    return { dryRun: argv.includes('--dry-run') || argv.includes('-DryRun') };
}

async function main() {
    const { dryRun } = parseArgs(process.argv.slice(2));
    const pool = new Pool({ connectionString: process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING });
    const client = await pool.connect();
    try {
        const gs = await client.query(
            `SELECT gs.id AS grade_subject_id
             FROM grades g
             JOIN grade_subjects gs ON gs.grade_id = g.id
             JOIN subjects s ON s.id = gs.subject_id
             WHERE s.code = 'math' AND g.code = 'G3'`
        );
        if (!gs.rows[0]) throw new Error('missing math grade_subject for G3');
        const gsId = gs.rows[0].grade_subject_id;

        const existing = await client.query(
            `SELECT id, is_active FROM knowledge_points
             WHERE grade_subject_id = $1 AND name_cn = $2`,
            [gsId, KP_CN]
        );
        if (existing.rows[0]) {
            const row = existing.rows[0];
            if (dryRun) {
                console.log(`dry-run update id=${row.id} active=${row.is_active}`);
                return;
            }
            await client.query(
                `UPDATE knowledge_points
                 SET is_active = true, description = $2, name_en = $3
                 WHERE id = $1`,
                [row.id, DESC, KP_EN]
            );
            console.log(`updated id=${row.id}`);
            return;
        }

        const maxSort = await client.query(
            `SELECT COALESCE(MAX(sort_order), 0)::int AS m FROM knowledge_points WHERE grade_subject_id = $1`,
            [gsId]
        );
        const sort = Number(maxSort.rows[0].m) + 1;
        if (dryRun) {
            console.log(`dry-run insert ${KP_CN} sort=${sort}`);
            return;
        }
        const ins = await client.query(
            `INSERT INTO knowledge_points(
                grade_subject_id, name_cn, name_en, unit_name_cn, unit_name_en,
                description, difficulty_avg, is_active, sort_order
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8)
             RETURNING id`,
            [gsId, KP_CN, KP_EN, '数与运算', 'Number & Operations', DESC, 3, sort]
        );
        console.log(`inserted id=${ins.rows[0].id} sort=${sort}`);
    } finally {
        client.release();
        await pool.end();
    }
}

main().catch((e) => {
    console.error(e && e.message ? e.message : e);
    process.exit(1);
});
