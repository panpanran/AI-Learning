'use strict';

const { parseRational } = require('./gridInAnswer');

/**
 * FS-20261024-math-grid-in
 * Math: ⌊N/5⌋ grid_in slots (N=5 → one), placed at end of each 5-block by default.
 */

function subjectSupportsGridIn(subjectCode) {
    return String(subjectCode || '').trim().toLowerCase() === 'math';
}

/**
 * @returns {Array<'mcq'|'grid_in'>}
 */
function buildQuestionTypePlan(numQuestions, subjectCode) {
    const n = Math.max(0, Math.min(20, Number(numQuestions) || 0));
    const plan = Array.from({ length: n }, () => 'mcq');
    if (!subjectSupportsGridIn(subjectCode) || n < 5) return plan;

    const gridCount = Math.floor(n / 5);
    for (let g = 0; g < gridCount; g++) {
        // 0-based: slots 4, 9, 14, ... (last of each block of 5)
        const idx = g * 5 + 4;
        if (idx < n) plan[idx] = 'grid_in';
    }
    return plan;
}

function countGridIn(list) {
    return (list || []).filter(t => (typeof t === 'string' ? t : (t && t.type)) === 'grid_in').length;
}

function defaultExtractOptions(options) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) return null;
    if (!Array.isArray(options.en) || !Array.isArray(options.zh)) return null;
    return { en: options.en, zh: options.zh };
}

/**
 * Type from the item itself, never from its position:
 * 4 bilingual options → 'mcq'; no options + numeric answers → 'grid_in'; otherwise null (unusable).
 */
function classifyQuestionShape(q, { extractOptions = defaultExtractOptions } = {}) {
    if (!q || typeof q !== 'object') return null;
    const opt = extractOptions(q.options);
    if (opt && Array.isArray(opt.en) && opt.en.length === 4 && Array.isArray(opt.zh) && opt.zh.length === 4) {
        return 'mcq';
    }
    if (hasAnyOptions(q.options)) return null;
    if (parseRational(q.answer_en) && parseRational(q.answer_cn)) return 'grid_in';
    return null;
}

function hasAnyOptions(options) {
    if (!options) return false;
    if (Array.isArray(options)) return options.length > 0;
    if (typeof options !== 'object') return Boolean(String(options).trim());
    return Object.values(options).some(v => (Array.isArray(v) ? v.length > 0 : v != null && v !== ''));
}

/**
 * Take items in order while respecting per-type quotas (gridTarget grid_in, n - gridTarget mcq).
 * Items must already carry `type`.
 */
function pickWithTypeQuota(list, n, gridTarget) {
    const quota = { grid_in: Math.max(0, gridTarget), mcq: Math.max(0, n - gridTarget) };
    const out = [];
    for (const q of list || []) {
        if (out.length >= n) break;
        const t = q && q.type === 'grid_in' ? 'grid_in' : 'mcq';
        if (quota[t] <= 0) continue;
        quota[t]--;
        out.push(q);
    }
    return out;
}

/** Place grid_in items on the plan's grid_in slots and mcq on mcq slots; overflow fills any free slot. */
function orderByTypePlan(list, typePlan) {
    const items = Array.isArray(list) ? list : [];
    const plan = Array.isArray(typePlan) && typePlan.length >= items.length
        ? typePlan.slice(0, items.length)
        : items.map(() => 'mcq');
    const slots = plan.map(() => null);
    const overflow = [];
    for (const q of items) {
        const t = q && q.type === 'grid_in' ? 'grid_in' : 'mcq';
        const idx = slots.findIndex((s, i) => s == null && plan[i] === t);
        if (idx < 0) overflow.push(q);
        else slots[idx] = q;
    }
    for (let i = 0; i < slots.length && overflow.length; i++) {
        if (slots[i] == null) slots[i] = overflow.shift();
    }
    return slots.filter(Boolean);
}

module.exports = {
    subjectSupportsGridIn,
    buildQuestionTypePlan,
    countGridIn,
    classifyQuestionShape,
    pickWithTypeQuota,
    orderByTypePlan,
};
