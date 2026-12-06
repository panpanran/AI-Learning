'use strict';

const crypto = require('crypto');
const { kpIsSubtractionWithin1000 } = require('./questionFigure');

/**
 * Phase C — KnowledgePointPlanner worker.
 * Decides which knowledge_point_id each question slot should use.
 */
async function buildKnowledgePointIdsPlan({
    pool,
    knowledgePoints,
    desiredCount,
    studentUserIds = [],
    gradeId = null,
    subjectId = null,
    useDb = false,
}) {
    const rawIds = (Array.isArray(knowledgePoints) ? knowledgePoints : [])
        .map((k) => (k && k.id != null ? Number(k.id) : null))
        .filter((x) => Number.isInteger(x));
    const ids = Array.from(new Set(rawIds));
    const n = ids.length;
    const m = Math.max(0, Number(desiredCount) || 0);
    if (!n || !m) return [];

    let ordered = ids.slice();

    if (useDb && pool && gradeId != null && subjectId != null && studentUserIds.length) {
        try {
            const r = await pool.query(
                `SELECT q.knowledge_point_id, COUNT(*)::int AS cnt
                 FROM history h
                 JOIN questions q ON q.id = h.question_id
                 WHERE h.user_id = ANY($1::int[])
                   AND q.grade_id = $2
                   AND q.subject_id = $3
                   AND q.knowledge_point_id = ANY($4::int[])
                 GROUP BY q.knowledge_point_id`,
                [studentUserIds, gradeId, subjectId, ids]
            );
            const cntMap = new Map();
            for (const row of (r.rows || [])) {
                const kid = row && row.knowledge_point_id != null ? Number(row.knowledge_point_id) : null;
                const cnt = row && row.cnt != null ? Number(row.cnt) : 0;
                if (Number.isInteger(kid)) cntMap.set(kid, cnt);
            }
            ordered.sort((a, b) => {
                const ca = cntMap.get(a) || 0;
                const cb = cntMap.get(b) || 0;
                if (ca !== cb) return ca - cb;
                return crypto.randomInt(0, 2) === 0 ? -1 : 1;
            });
        } catch {
            ordered = shuffleIds(ids);
        }
    } else {
        ordered = shuffleIds(ids);
    }

    if (m <= n) return ordered.slice(0, m);

    const plan = ordered.slice();
    const poolSize = Math.min(ordered.length, Math.max(3, Math.ceil(ordered.length / 3)));
    const repeatPool = ordered.slice(0, poolSize);
    while (plan.length < m) {
        plan.push(repeatPool[crypto.randomInt(0, repeatPool.length)]);
    }
    return plan;
}

function shuffleIds(ids) {
    const ordered = ids.slice();
    for (let i = ordered.length - 1; i > 0; i--) {
        const j = crypto.randomInt(0, i + 1);
        const tmp = ordered[i];
        ordered[i] = ordered[j];
        ordered[j] = tmp;
    }
    return ordered;
}

function kpBlob(kp) {
    if (!kp) return '';
    return `${kp.name_cn || ''} ${kp.name_en || ''} ${kp.name || ''}`;
}

function isFigureCoverageKp(kp) {
    const blob = kpBlob(kp);
    if (!blob) return false;
    // Do NOT match bare "竖式/规范" algorithm KPs — only the dedicated column ± KP.
    if (kpIsSubtractionWithin1000(kp)) return true;
    if (/三位数加减/.test(blob)) return true;
    if (/three-digit.*(add|sub)|3-digit add\/sub|column.*(add|sub)/i.test(blob)) return true;
    if (/周长与面积|perimeter\s*&\s*area|perimeter and area/i.test(blob)) return true;
    return false;
}

/**
 * For math G3/G4 packs: guarantee ≥1 plan slot uses a column-± or perimeter/area KP
 * when those KPs exist in the active pool.
 */
function ensureFigureCoverageInPlan(plan, knowledgePoints, { enabled = true } = {}) {
    if (!enabled) return Array.isArray(plan) ? plan.slice() : [];
    const out = Array.isArray(plan) ? plan.map((x) => Number(x)).filter((x) => Number.isInteger(x)) : [];
    if (!out.length) return out;

    const byId = new Map();
    for (const kp of (Array.isArray(knowledgePoints) ? knowledgePoints : [])) {
        if (kp && kp.id != null) byId.set(Number(kp.id), kp);
    }

    const already = out.some((id) => isFigureCoverageKp(byId.get(id)));
    if (already) return out;

    const targets = [];
    for (const kp of byId.values()) {
        if (isFigureCoverageKp(kp)) targets.push(Number(kp.id));
    }
    if (!targets.length) return out;

    const pick = targets[crypto.randomInt(0, targets.length)];
    // Replace last slot so earlier least-practiced picks stay intact when history-weighted.
    out[out.length - 1] = pick;
    return out;
}

/**
 * Form-agent parity: when both column and area KPs exist, reserve one slot each.
 * Does not replace ensureFigureCoverageInPlan (still "at least one").
 */
function ensureVerticalAndAreaInPlan(plan, knowledgePoints, { enabled = true } = {}) {
    if (!enabled) return Array.isArray(plan) ? plan.slice() : [];
    const out = Array.isArray(plan) ? plan.map((x) => Number(x)).filter((x) => Number.isInteger(x)) : [];
    if (out.length < 2) return out;

    const byId = new Map();
    for (const kp of (Array.isArray(knowledgePoints) ? knowledgePoints : [])) {
        if (kp && kp.id != null) byId.set(Number(kp.id), kp);
    }
    let verticalId = null;
    let subtractionVerticalId = null;
    let areaId = null;
    for (const kp of byId.values()) {
        const blob = kpBlob(kp);
        if (kpIsSubtractionWithin1000(kp)) {
            subtractionVerticalId = Number(kp.id);
        } else if (/三位数加减/.test(blob) || /three-digit.*(add|sub)|3-digit add\/sub|column.*(add|sub)/i.test(blob)) {
            verticalId = Number(kp.id);
        } else if (/周长与面积|perimeter\s*&\s*area|perimeter and area/i.test(blob)) {
            areaId = Number(kp.id);
        }
    }
    // Prefer the subtraction-within-1000 point so the reserved column is a minus, not only addition.
    const columnId = subtractionVerticalId != null ? subtractionVerticalId : verticalId;
    const has = (id) => id != null && out.includes(id);
    if (columnId != null && !has(columnId)) out[out.length - 1] = columnId;
    if (areaId != null && !has(areaId)) {
        const idx = out.findIndex((id) => id !== columnId && id !== areaId);
        out[idx >= 0 ? idx : 0] = areaId;
    }
    return out;
}

function shouldForceFigureCoverage({ subjectCode, gradeCode, gradeLevel } = {}) {
    const subj = String(subjectCode || '').toLowerCase();
    if (subj !== 'math' && subj !== 'mathematics') return false;
    const code = String(gradeCode || '').toUpperCase();
    if (code === 'G3' || code === 'G4' || code === '3' || code === '4') return true;
    const lvl = Number(gradeLevel);
    return lvl === 3 || lvl === 4;
}

module.exports = {
    buildKnowledgePointIdsPlan,
    ensureFigureCoverageInPlan,
    ensureVerticalAndAreaInPlan,
    isFigureCoverageKp,
    shouldForceFigureCoverage,
};
