/*
  FS-20261117-math-addsub-area-figures
  - Upsert G3/G4 active KP: 三位数加减（竖式）
  - Retire volume/surface mis-tags under Perimeter & area KPs

  Usage (from backend/):
    node scripts/seed_g3g4_addsub_area_figures.js --dry-run
    node scripts/seed_g3g4_addsub_area_figures.js
*/
'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });
const { Pool } = require('pg');

const MARKER = 'FS-20261117-math-addsub-area-figures';
const KP_CN = '三位数加减（竖式）';
const KP_EN = '3-digit add/sub (column)';

function parseArgs(argv) {
    return { dryRun: argv.includes('--dry-run') || argv.includes('-DryRun') };
}

async function upsertColumnAddSubKp(client, gradeCode, dryRun) {
    const gs = await client.query(
        `SELECT gs.id AS grade_subject_id, g.id AS grade_id
         FROM grades g
         JOIN grade_subjects gs ON gs.grade_id = g.id
         JOIN subjects s ON s.id = gs.subject_id
         WHERE s.code = 'math' AND g.code = $1`,
        [gradeCode]
    );
    if (!gs.rows[0]) throw new Error(`missing math grade_subject for ${gradeCode}`);
    const { grade_subject_id: gsId } = gs.rows[0];

    const existing = await client.query(
        `SELECT id, is_active FROM knowledge_points
         WHERE grade_subject_id = $1 AND name_cn = $2`,
        [gsId, KP_CN]
    );
    if (existing.rows[0]) {
        if (!existing.rows[0].is_active) {
            if (!dryRun) {
                await client.query(`UPDATE knowledge_points SET is_active = true WHERE id = $1`, [existing.rows[0].id]);
            }
            console.log(`[${gradeCode}] reactivated KP id=${existing.rows[0].id}`);
            return existing.rows[0].id;
        }
        console.log(`[${gradeCode}] KP already active id=${existing.rows[0].id}`);
        return existing.rows[0].id;
    }

    const maxSort = await client.query(
        `SELECT COALESCE(MAX(sort_order), 0)::int AS m FROM knowledge_points WHERE grade_subject_id = $1`,
        [gsId]
    );
    const sort = Number(maxSort.rows[0].m) + 1;
    const desc = `${MARKER} Three-digit addition/subtraction with column (vertical) algorithm; prefer metadata.figure vertical_arith.`;
    if (dryRun) {
        console.log(`[${gradeCode}] dry-run insert ${KP_CN} sort=${sort}`);
        return null;
    }
    const ins = await client.query(
        `INSERT INTO knowledge_points(
            name_cn, name_en, unit_name_cn, unit_name_en, description,
            difficulty_avg, is_active, sort_order, grade_subject_id
         ) VALUES ($1,$2,$3,$4,$5,$6,true,$7,$8)
         RETURNING id`,
        [KP_CN, KP_EN, '数与运算', 'Number & Operations', desc, 3, sort, gsId]
    );
    console.log(`[${gradeCode}] inserted KP id=${ins.rows[0].id}`);
    return ins.rows[0].id;
}

async function retireAreaKpHygiene(client, dryRun) {
    const r = await client.query(
        `SELECT q.id, g.code AS grade, LEFT(q.content_en, 80) AS stem
         FROM questions q
         JOIN knowledge_points kp ON kp.id = q.knowledge_point_id
         JOIN grades g ON g.id = q.grade_id
         JOIN subjects s ON s.id = q.subject_id
         WHERE s.code = 'math'
           AND g.code IN ('G3','G4')
           AND q.retired_at IS NULL
           AND kp.name_en ILIKE 'Perimeter & area%'
           AND (
             q.content_en ILIKE '%volume%' OR q.content_cn ILIKE '%体积%'
             OR q.content_en ILIKE '%surface area%' OR q.content_cn ILIKE '%表面积%'
             OR q.content_en ILIKE '%cubic%' OR q.content_en ILIKE '%prism%'
           )`
    );
    console.log(`area-KP hygiene candidates: ${r.rows.length}`);
    for (const row of r.rows.slice(0, 20)) {
        console.log(`  #${row.id} [${row.grade}] ${row.stem}`);
    }
    if (!r.rows.length || dryRun) return r.rows.length;
    const ids = r.rows.map((x) => x.id);
    await client.query(
        `UPDATE questions
         SET retired_at = now(),
             retired_reason = $2
         WHERE id = ANY($1::int[]) AND retired_at IS NULL`,
        [ids, `${MARKER}: volume/surface mis-tagged under Perimeter & area`]
    );
    return ids.length;
}

async function main() {
    const { dryRun } = parseArgs(process.argv.slice(2));
    const pool = new Pool({ connectionString: process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING });
    const client = await pool.connect();
    try {
        if (!dryRun) await client.query('BEGIN');
        for (const code of ['G3', 'G4']) {
            await upsertColumnAddSubKp(client, code, dryRun);
        }
        const n = await retireAreaKpHygiene(client, dryRun);
        console.log(`retired (or would retire)=${n} dryRun=${dryRun}`);
        if (!dryRun) await client.query('COMMIT');
    } catch (e) {
        if (!dryRun) await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
        await pool.end();
    }
}

main().catch((e) => {
    console.error(e && e.message ? e.message : e);
    process.exit(1);
});
