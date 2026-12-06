'use strict';

/** Follow-up generations after a short first reply. FS-20261206-question-top-up. */

const MAX_QUESTION_TOP_UPS = 2;

/**
 * First call keeps spare questions so filters have extras.
 * avoid-metadata present → missing + 10; otherwise missing + 5.
 */
function initialAskCount(missing, avoidMetadataCount) {
    const m = Math.max(0, Number(missing) || 0);
    if (!m) return 0;
    const pad = Number(avoidMetadataCount) > 0 ? 10 : 5;
    return m + pad;
}

/** A follow-up asks only for the questions still missing. */
function topUpAskCount(stillMissing) {
    return Math.max(0, Number(stillMissing) || 0);
}

/**
 * On a follow-up, fill-in slots come first so an early stop still writes them.
 * @returns {Array<'mcq'|'grid_in'>}
 */
function continuationTypePlan(askN, gridNeeded) {
    const n = Math.max(0, Number(askN) || 0);
    const g = Math.max(0, Math.min(n, Number(gridNeeded) || 0));
    return [
        ...Array.from({ length: g }, () => 'grid_in'),
        ...Array.from({ length: n - g }, () => 'mcq'),
    ];
}

/**
 * Next exact call, or null when this call should not ask again.
 * exactAsk calls are already the follow-up, so they do not schedule another one here.
 */
function nextTopUpSpec({
    missing,
    acceptedCount,
    gridTarget,
    gridHave,
    attempt,
    maxAttempts = MAX_QUESTION_TOP_UPS,
    exactAsk = false,
} = {}) {
    if (exactAsk) return null;
    const tries = Number(attempt) || 0;
    const cap = Math.max(0, Number(maxAttempts) || 0);
    if (tries >= cap) return null;
    const still = Math.max(0, (Number(missing) || 0) - (Number(acceptedCount) || 0));
    if (!still) return null;
    const gridStill = Math.max(0, (Number(gridTarget) || 0) - (Number(gridHave) || 0));
    const gridAsk = Math.min(still, gridStill);
    return {
        askN: still,
        gridAsk,
        types: continuationTypePlan(still, gridAsk),
    };
}

function alreadyAcceptedNote(questions, lang) {
    const seen = new Set();
    const lines = [];
    for (const q of Array.isArray(questions) ? questions : []) {
        if (!q || typeof q !== 'object') continue;
        const hash = q.content_options_hash ? String(q.content_options_hash) : '';
        const key = hash || `${q.type || q.question_type || ''}|${q.content_en || ''}|${q.content_cn || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const type = (q.type || q.question_type) === 'grid_in' ? 'grid_in' : 'mcq';
        const stem = String(q.content_en || q.content_cn || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        const nums = q.metadata && Array.isArray(q.metadata.nums) ? q.metadata.nums.join(',') : '';
        lines.push(`${lines.length + 1}. [${type}] ${stem}${nums ? ` nums=${nums}` : ''}`);
        if (lines.length >= 20) break;
    }
    const body = lines.join('\n');
    if (lang === 'zh') {
        return [
            '下面这些题已经收下。不要再写，也不要改写：',
            body || '（无）',
            '这次只写还缺的新题。questions.length 必须等于本次要求的题数。',
            '每一道的题干、选项或数字答案、解析都写全之前，不要结束 JSON。',
            '题型计划里的 grid_in 必须是没有选项的数字填空，并且排在最前面。',
        ].join('\n');
    }
    return [
        'These questions are already accepted. Do not write them again:',
        body || '(none)',
        'Write only the missing new questions. questions.length must equal the requested count for this call.',
        'Do not close the JSON until every requested question has its stem, options or numeric answer, and explanation.',
        'A grid_in item in the type plan must be a numeric fill-in with no options, and it comes first.',
    ].join('\n');
}

module.exports = {
    MAX_QUESTION_TOP_UPS,
    initialAskCount,
    topUpAskCount,
    continuationTypePlan,
    nextTopUpSpec,
    alreadyAcceptedNote,
};
