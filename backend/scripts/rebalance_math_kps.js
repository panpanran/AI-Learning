/*
  FS-20260907-math-kp-rebalance
  Soft-deactivate bloated 解题方法 KPs; insert grade-appropriate ×÷ (and G3–G4 fraction) KPs.

  Usage (from backend/):
    node scripts/rebalance_math_kps.js --dry-run
    node scripts/rebalance_math_kps.js
    node scripts/rebalance_math_kps.js --audit-only
*/

'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });
const { Pool } = require('pg');

const MARKER = 'rebalance:20260907';

// FS-20261121: dropped 估算检验 — do not keep/re-activate estimation method KP.
const KEEP_METHOD_SUFFIXES = [
  '解题方法（基础）：审题标注',
  '解题方法（基础）：画线段图',
  '解题方法（基础）：表达规范',
];

/** Extra KPs to insert per grade code (on top of existing 乘除意义与算法 rows). */
const ADDS_BY_GRADE = {
  G1: [
    kp('乘法初步：认识与口诀', 'Intro multiplication: meaning & facts', '数与运算', 'Number & Operations', 'Understand multiplication as equal groups; basic facts.', 2),
    kp('除法初步：平均分', 'Intro division: equal sharing', '数与运算', 'Number & Operations', 'Share equally; relate to multiplication.', 2),
    kp('乘除简单应用题', 'Simple ×÷ word problems', '数与运算', 'Number & Operations', 'One-step multiplication or division stories.', 3),
  ],
  G2: [
    kp('表内乘法', 'Multiplication within tables', '数与运算', 'Number & Operations', 'Fluency with multiplication facts.', 2),
    kp('表内除法', 'Division within tables', '数与运算', 'Number & Operations', 'Division facts related to multiplication tables.', 2),
    kp('乘除应用题', '×÷ word problems', '数与运算', 'Number & Operations', 'One- and simple two-step ×÷ stories.', 3),
  ],
  G3: [
    kp('两位数乘一位数', '2-digit × 1-digit', '数与运算', 'Number & Operations', 'Multiply two-digit by one-digit numbers.', 3),
    kp('有余数的除法', 'Division with remainder', '数与运算', 'Number & Operations', 'Divide with remainder; interpret leftover.', 3),
    // FS-20261121: do not re-add 乘除估算
    kp('分数初步：认识几分之几', 'Fractions intro: unit fractions', '数与运算', 'Number & Operations', 'Recognize and name simple fractions.', 3),
    kp('同分母分数比较', 'Compare same-denominator fractions', '数与运算', 'Number & Operations', 'Compare fractions with equal denominators.', 3),
  ],
  G4: [
    kp('多位数乘法', 'Multi-digit multiplication', '数与运算', 'Number & Operations', 'Multiply multi-digit whole numbers.', 4),
    kp('多位数除法', 'Multi-digit division', '数与运算', 'Number & Operations', 'Divide multi-digit numbers (incl. simple long division).', 4),
    // FS-20261121: do not re-add 乘除估算
    kp('乘除应用题', '×÷ word problems', '数与运算', 'Number & Operations', 'Multi-step multiplication and division problems.', 4),
    kp('三位数乘两位数', '3-digit × 2-digit', '数与运算', 'Number & Operations', 'Multiply three-digit by two-digit numbers.', 4),
    kp('除数是两位数的除法', 'Division by 2-digit divisors', '数与运算', 'Number & Operations', 'Divide by two-digit divisors with checking.', 4),
    kp('分数意义', 'Fraction meaning', '数与运算', 'Number & Operations', 'Fraction as part of a whole / set.', 3),
    kp('分数加减（同分母）', 'Add/sub fractions (same denominator)', '数与运算', 'Number & Operations', 'Add and subtract fractions with like denominators.', 4),
  ],
  G5: [
    kp('小数乘除', 'Decimal ×÷', '数与运算', 'Number & Operations', 'Multiply and divide decimals.', 4),
    kp('分数乘除', 'Fraction ×÷', '数与运算', 'Number & Operations', 'Multiply and divide fractions.', 4),
    kp('百分数与乘除入门', 'Percents with ×÷ intro', '数与运算', 'Number & Operations', 'Relate percents to multiplication and division.', 4),
  ],
  G6: [
    kp('比与比例中的乘除', '×÷ in ratios and proportions', '数与运算', 'Number & Operations', 'Use multiplication and division with ratios and proportions.', 4),
    kp('分数小数百分数互化（乘除）', 'Fraction–decimal–percent via ×÷', '数与运算', 'Number & Operations', 'Convert among fractions, decimals, and percents using ×÷.', 4),
    kp('综合乘除应用', 'Mixed ×÷ applications', '数与运算', 'Number & Operations', 'Multi-step problems emphasizing multiplication and division.', 4),
  ],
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

function isMulDiv(row) {
  const blob = [row.name_cn, row.name_en, row.unit_name_cn, row.unit_name_en, row.description]
    .map((x) => (x || '').toLowerCase())
    .join(' ');
  // Match FS AC-2 classifier: 乘|除|multiplication|division
  return /乘|除|multipl|division/.test(blob) && !/^解题方法/.test(String(row.name_cn || ''));
}

function isFraction(row) {
  const blob = [row.name_cn, row.name_en, row.description].map((x) => (x || '').toLowerCase()).join(' ');
  return /分数|fraction/.test(blob);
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
  const methodActive = active.filter((r) => String(r.name_cn || '').startsWith('解题方法'));
  const mulDiv = active.filter(isMulDiv);
  const frac = active.filter(isFraction);
  return {
    code,
    total: rows.length,
    active: active.length,
    method_active: methodActive.length,
    mul_div_active: mulDiv.length,
    frac_active: frac.length,
    mul_div_share: active.length ? +(mulDiv.length / active.length).toFixed(3) : 0,
  };
}

function printAudit(label, audits) {
  console.log(`\n=== ${label} ===`);
  for (const a of audits) {
    console.log(
      `${a.code}: active=${a.active} method=${a.method_active} mul_div=${a.mul_div_active}` +
        ` (${(a.mul_div_share * 100).toFixed(1)}%) frac=${a.frac_active}`
    );
  }
}

function checkAcs(audits) {
  const failures = [];
  for (const a of audits) {
    if (a.method_active > 4) failures.push(`${a.code} AC-1 method_active=${a.method_active}`);
    if (a.mul_div_active < 6) failures.push(`${a.code} AC-2 mul_div_active=${a.mul_div_active}`);
    if ((a.code === 'G3' || a.code === 'G4') && a.frac_active < 2) {
      failures.push(`${a.code} AC-3 frac_active=${a.frac_active}`);
    }
    if (a.code === 'G4' && a.mul_div_share < 0.2) {
      failures.push(`${a.code} AC-5 mul_div_share=${a.mul_div_share}`);
    }
  }
  return failures;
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

      // Deactivate method KPs not in keep list
      for (const row of rows) {
        const name = String(row.name_cn || '');
        if (!name.startsWith('解题方法')) continue;
        if (KEEP_METHOD_SUFFIXES.includes(name)) continue;
        if (row.is_active === false) continue;
        summary.deactivated.push({ grade: g.code, id: row.id, name_cn: name });
        if (!dryRun) {
          await pool.query(
            `UPDATE knowledge_points SET is_active = FALSE WHERE id = $1`,
            [row.id]
          );
        }
      }

      // Insert adds
      const existingNames = new Set(rows.map((r) => String(r.name_cn || '')));
      const adds = ADDS_BY_GRADE[g.code] || [];
      for (const item of adds) {
        if (existingNames.has(item.name_cn)) {
          // Ensure active if previously inserted but inactive
          const existing = rows.find((r) => r.name_cn === item.name_cn);
          if (existing && existing.is_active === false) {
            summary.deactivated.push({
              grade: g.code,
              id: existing.id,
              name_cn: item.name_cn,
              note: 'will_reactivate',
            });
            if (!dryRun) {
              await pool.query(
                `UPDATE knowledge_points SET is_active = TRUE WHERE id = $1`,
                [existing.id]
              );
            }
          } else {
            summary.skipped_existing.push({ grade: g.code, name_cn: item.name_cn });
          }
          continue;
        }
        summary.inserted.push({ grade: g.code, name_cn: item.name_cn, sort_order: nextSort });
        if (!dryRun) {
          await pool.query(
            `INSERT INTO knowledge_points
              (grade_subject_id, name_cn, name_en, unit_name_cn, unit_name_en,
               description, difficulty_avg, is_active, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8)`,
            [
              g.grade_subject_id,
              item.name_cn,
              item.name_en,
              item.unit_name_cn,
              item.unit_name_en,
              item.description,
              item.difficulty_avg,
              nextSort,
            ]
          );
        }
        existingNames.add(item.name_cn);
        nextSort += 1;
      }
    }

    console.log(`\nMode: ${dryRun ? 'DRY-RUN' : 'APPLY'}`);
    console.log(`Would deactivate / deactivated: ${summary.deactivated.filter((x) => x.note !== 'will_reactivate').length}`);
    console.log(`Would insert / inserted: ${summary.inserted.length}`);
    console.log(`Skipped existing: ${summary.skipped_existing.length}`);

    if (summary.deactivated.length) {
      console.log('\nDeactivate sample (first 12):');
      for (const d of summary.deactivated.slice(0, 12)) {
        console.log(`  ${d.grade} #${d.id} ${d.name_cn}${d.note ? ` (${d.note})` : ''}`);
      }
    }
    if (summary.inserted.length) {
      console.log('\nInserts:');
      for (const i of summary.inserted) {
        console.log(`  ${i.grade} ${i.name_cn} sort=${i.sort_order}`);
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
      console.log('\nAC checks: PASS (AC-1..AC-3, AC-5; AC-4 = re-run script)');
    }
  } finally {
    await pool.end().catch(() => {});
  }
}

/** Simulate post-state for dry-run AC checks without writing. */
function simulateAfter(rows, gradeCode, summary) {
  const deactivatedIds = new Set(
    summary.deactivated
      .filter((d) => d.grade === gradeCode && d.note !== 'will_reactivate')
      .map((d) => d.id)
  );
  const reactivatedIds = new Set(
    summary.deactivated
      .filter((d) => d.grade === gradeCode && d.note === 'will_reactivate')
      .map((d) => d.id)
  );
  const out = rows.map((r) => {
    const copy = { ...r };
    if (deactivatedIds.has(r.id)) copy.is_active = false;
    if (reactivatedIds.has(r.id)) copy.is_active = true;
    return copy;
  });
  for (const ins of summary.inserted.filter((i) => i.grade === gradeCode)) {
    const def = (ADDS_BY_GRADE[gradeCode] || []).find((x) => x.name_cn === ins.name_cn);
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

main().catch((e) => {
  console.error(e && e.message ? e.message : e);
  process.exitCode = 1;
});
