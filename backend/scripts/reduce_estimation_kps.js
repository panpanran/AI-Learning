/*
  FS-20261121-reduce-estimation-mental
  Soft-deactivate estimation KPs (G1–G6); keep non-estimation ×÷ floor for G3/G4.

  Usage (from backend/):
    node scripts/reduce_estimation_kps.js --dry-run
    node scripts/reduce_estimation_kps.js
    node scripts/reduce_estimation_kps.js --audit-only
*/

'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });
const { Pool } = require('pg');

// Avoid the substring "estimat" so isEstimationBlob does not false-positive on inserts.
const MARKER = 'reduce-est-kp:20261121';

const DEACTIVATE_NAMES = [
  '乘除估算',
  '解题方法（基础）：估算检验',
];

/** Non-estimation ×÷ inserts if G3/G4 would fall below 6 after deactivation. */
const REPLACEMENT_BY_GRADE = {
  G3: kp(
    '两位数除一位数',
    '2-digit ÷ 1-digit',
    '数与运算',
    'Number & Operations',
    'Divide two-digit numbers by one-digit divisors (exact quotient or with remainder as appropriate).',
    3
  ),
};

function kp(name_cn, name_en, unit_cn, unit_en, description, difficulty) {
  return {
    name_cn,
    name_en,
    unit_name_cn: unit_cn,
    unit_name_en: unit_en,
    description: `${MARKER} ${description}`,
    difficulty_avg: difficulty,
  };
}

function isEstimationName(nameCn) {
  return DEACTIVATE_NAMES.includes(String(nameCn || ''));
}

function isEstimationBlob(row) {
  const blob = [row.name_cn, row.name_en, row.description]
    .map((x) => (x || '').toLowerCase())
    .join(' ');
  return /估算|estimat/.test(blob);
}

function isMulDiv(row) {
  const blob = [row.name_cn, row.name_en, row.unit_name_cn, row.unit_name_en, row.description]
    .map((x) => (x || '').toLowerCase())
    .join(' ');
  return /乘|除|multipl|division/.test(blob) && !/^解题方法/.test(String(row.name_cn || ''));
}

function isNonEstimationMulDiv(row) {
  return isMulDiv(row) && !isEstimationBlob(row);
}

function parseArgs(argv) {
  return {
    dryRun: argv.includes('--dry-run') || argv.includes('-DryRun'),
    auditOnly: argv.includes('--audit-only'),
  };
}

async function loadMathGradeSubjects(pool) {
  const r = await pool.query(
    `SELECT g.code, g.level, gs.id AS grade_subject_id
     FROM grades g
     JOIN grade_subjects gs ON gs.grade_id = g.id
     JOIN subjects s ON s.id = gs.subject_id
     WHERE s.code = 'math' AND g.code ~ '^G[1-6]$'
     ORDER BY g.level`
  );
  return r.rows;
}

async function loadKps(pool, gradeSubjectId) {
  const r = await pool.query(
    `SELECT id, name_cn, name_en, unit_name_cn, unit_name_en, description,
            sort_order, is_active, difficulty_avg
     FROM knowledge_points
     WHERE grade_subject_id = $1
     ORDER BY sort_order NULLS LAST, id`,
    [gradeSubjectId]
  );
  return r.rows;
}

function auditGrade(code, rows) {
  const active = rows.filter((r) => r.is_active !== false);
  const estActive = active.filter((r) => isEstimationName(r.name_cn));
  const mulDivNonEst = active.filter(isNonEstimationMulDiv);
  return {
    code,
    active: active.length,
    estimation_active: estActive.length,
    estimation_names: estActive.map((r) => r.name_cn),
    mul_div_non_est: mulDivNonEst.length,
  };
}

function printAudit(label, audits) {
  console.log(`\n=== ${label} ===`);
  for (const a of audits) {
    const names = a.estimation_names.length ? ` [${a.estimation_names.join(', ')}]` : '';
    console.log(
      `${a.code}: active=${a.active} estimation_active=${a.estimation_active}${names}` +
        ` mul_div_non_est=${a.mul_div_non_est}`
    );
  }
}

function checkAcs(audits) {
  const failures = [];
  for (const a of audits) {
    if (a.estimation_active > 0) {
      failures.push(`${a.code} AC-1/AC-2 estimation_active=${a.estimation_active}`);
    }
    if ((a.code === 'G3' || a.code === 'G4') && a.mul_div_non_est < 6) {
      failures.push(`${a.code} AC-3 mul_div_non_est=${a.mul_div_non_est}`);
    }
  }
  return failures;
}

function simulateAfter(rows, gradeCode, summary) {
  const deactivatedIds = new Set(
    summary.deactivated.filter((d) => d.grade === gradeCode).map((d) => d.id)
  );
  const reactivatedNames = new Set(
    summary.inserted
      .filter((i) => i.grade === gradeCode && i.note === 'reactivate')
      .map((i) => i.name_cn)
  );
  const out = rows.map((r) => {
    const copy = { ...r };
    if (deactivatedIds.has(r.id)) copy.is_active = false;
    if (reactivatedNames.has(r.name_cn)) copy.is_active = true;
    return copy;
  });
  for (const ins of summary.inserted.filter((i) => i.grade === gradeCode && i.note !== 'reactivate')) {
    const def = REPLACEMENT_BY_GRADE[gradeCode];
    out.push({
      id: -1,
      name_cn: ins.name_cn,
      name_en: def ? def.name_en : '',
      unit_name_cn: def ? def.unit_name_cn : '',
      unit_name_en: def ? def.unit_name_en : '',
      description: def ? def.description : MARKER,
      is_active: true,
      sort_order: ins.sort_order,
    });
  }
  return out;
}

async function main() {
  const { dryRun, auditOnly } = parseArgs(process.argv.slice(2));
  const cs = process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING;
  if (!cs) {
    console.error('Missing DATABASE_URL (or PG_CONNECTION_STRING) in .env.local');
    process.exitCode = 2;
    return;
  }

  const pool = new Pool({ connectionString: cs });
  const summary = {
    deactivated: [],
    inserted: [],
    skipped_existing: [],
  };

  try {
    const grades = await loadMathGradeSubjects(pool);
    const before = [];
    for (const g of grades) {
      const rows = await loadKps(pool, g.grade_subject_id);
      before.push(auditGrade(g.code, rows));
    }
    printAudit('BEFORE', before);

    if (auditOnly) {
      const fails = checkAcs(before);
      console.log(fails.length ? `AC failures:\n- ${fails.join('\n- ')}` : 'All AC checks pass.');
      return;
    }

    for (const g of grades) {
      const rows = await loadKps(pool, g.grade_subject_id);
      const maxSort = rows.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), 0);
      let nextSort = maxSort + 1;

      for (const row of rows) {
        if (!isEstimationName(row.name_cn)) continue;
        if (row.is_active === false) continue;
        summary.deactivated.push({ grade: g.code, id: row.id, name_cn: row.name_cn });
        if (!dryRun) {
          await pool.query(`UPDATE knowledge_points SET is_active = FALSE WHERE id = $1`, [row.id]);
        }
      }

      // Recompute active non-est mul/div after planned deactivations
      const afterDeact = rows.map((r) => {
        const copy = { ...r };
        if (isEstimationName(r.name_cn)) copy.is_active = false;
        return copy;
      });
      let nonEstMulDiv = afterDeact.filter((r) => r.is_active !== false && isNonEstimationMulDiv(r)).length;

      const replacement = REPLACEMENT_BY_GRADE[g.code];
      if (replacement && (g.code === 'G3' || g.code === 'G4') && nonEstMulDiv < 6) {
        const existing = rows.find((r) => r.name_cn === replacement.name_cn);
        if (existing) {
          if (existing.is_active === false) {
            summary.inserted.push({
              grade: g.code,
              name_cn: replacement.name_cn,
              sort_order: existing.sort_order,
              note: 'reactivate',
            });
            if (!dryRun) {
              await pool.query(`UPDATE knowledge_points SET is_active = TRUE WHERE id = $1`, [existing.id]);
            }
            nonEstMulDiv += 1;
          } else {
            summary.skipped_existing.push({ grade: g.code, name_cn: replacement.name_cn });
          }
        } else {
          summary.inserted.push({ grade: g.code, name_cn: replacement.name_cn, sort_order: nextSort });
          if (!dryRun) {
            await pool.query(
              `INSERT INTO knowledge_points
                (grade_subject_id, name_cn, name_en, unit_name_cn, unit_name_en,
                 description, difficulty_avg, is_active, sort_order)
               VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8)`,
              [
                g.grade_subject_id,
                replacement.name_cn,
                replacement.name_en,
                replacement.unit_name_cn,
                replacement.unit_name_en,
                replacement.description,
                replacement.difficulty_avg,
                nextSort,
              ]
            );
          }
          nextSort += 1;
          nonEstMulDiv += 1;
        }
      }
    }

    console.log(`\nMode: ${dryRun ? 'DRY-RUN' : 'APPLY'}`);
    console.log(`Would deactivate / deactivated: ${summary.deactivated.length}`);
    console.log(`Would insert / inserted: ${summary.inserted.length}`);
    console.log(`Skipped existing: ${summary.skipped_existing.length}`);

    if (summary.deactivated.length) {
      console.log('\nDeactivations:');
      for (const d of summary.deactivated) {
        console.log(`  ${d.grade} #${d.id} ${d.name_cn}`);
      }
    }
    if (summary.inserted.length) {
      console.log('\nInserts / reactivations:');
      for (const i of summary.inserted) {
        console.log(`  ${i.grade} ${i.name_cn} sort=${i.sort_order}${i.note ? ` (${i.note})` : ''}`);
      }
    }

    const after = [];
    for (const g of grades) {
      const rows = dryRun
        ? simulateAfter(await loadKps(pool, g.grade_subject_id), g.code, summary)
        : await loadKps(pool, g.grade_subject_id);
      after.push(auditGrade(g.code, rows));
    }
    printAudit(dryRun ? 'AFTER (simulated)' : 'AFTER', after);

    const fails = checkAcs(after);
    if (fails.length) {
      console.error(`\nAC check FAILED:\n- ${fails.join('\n- ')}`);
      process.exitCode = 1;
    } else {
      console.log('\nAC checks: PASS (AC-1..AC-3; AC-4 = re-run script)');
    }
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((e) => {
  console.error(e && e.message ? e.message : e);
  process.exitCode = 1;
});
