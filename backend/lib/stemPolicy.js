'use strict';

/**
 * Questions that ask the child to name a trick instead of the number.
 * Example: "What is the mental strategy to add 29 + 31 quickly?"
 */
const STRATEGY_STEM = /mental\s+strategy|what(?:'s| is) the\s+.{0,60}strategy|心算策略|心算方法|口算策略|口算技巧|口算方法|用什么(?:方法|策略)|哪种(?:方法|策略)|什么策略/i;

/** Grade 3 has no estimation or rounding. "around" must not match. */
const ESTIMATE_STEM = /\bestimat(?:e|es|ed|ion|ions)\b|\brounding\b|round(?:ing|ed|s)?\s+.{0,48}\bnearest\b|\bnearest\s+(?:ten|hundred|thousand)\b|估算|四舍五入|近似值|取近似/i;
const ESTIMATE_CONTEXT = /\bestimat|\brounding\b|四舍五入|估算/i;

function questionText(q) {
    if (!q || typeof q !== 'object') return '';
    return [q.content_en, q.content_cn, q.content, q.explanation_en, q.explanation_cn]
        .filter((part) => part != null)
        .join('\n');
}

function contentText(q) {
    if (!q || typeof q !== 'object') return '';
    return [q.content_en, q.content_cn, q.content]
        .filter((part) => part != null)
        .join('\n');
}

function isEstimateOrRoundingQuestion(q) {
    if (!q || typeof q !== 'object') return false;
    if (ESTIMATE_STEM.test(contentText(q))) return true;
    const meta = q.metadata && typeof q.metadata === 'object' ? q.metadata : {};
    return ESTIMATE_CONTEXT.test([meta.context, meta.type].filter((part) => part != null).join(' '));
}

function isMentalStrategyQuestion(q) {
    return STRATEGY_STEM.test(questionText(q)) || isEstimateOrRoundingQuestion(q);
}

function dropMentalStrategyQuestions(questions) {
    return (Array.isArray(questions) ? questions : []).filter((q) => !isMentalStrategyQuestion(q));
}

module.exports = {
    isMentalStrategyQuestion,
    isEstimateOrRoundingQuestion,
    dropMentalStrategyQuestions,
};
