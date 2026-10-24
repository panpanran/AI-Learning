'use strict';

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

module.exports = {
    subjectSupportsGridIn,
    buildQuestionTypePlan,
};
