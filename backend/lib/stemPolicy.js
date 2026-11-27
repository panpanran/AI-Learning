'use strict';

/**
 * Questions that ask the child to name a trick instead of the number.
 * Example: "What is the mental strategy to add 29 + 31 quickly?"
 */
const STRATEGY_STEM = /mental\s+strategy|what(?:'s| is) the\s+.{0,60}strategy|心算策略|心算方法|口算策略|口算技巧|口算方法|用什么(?:方法|策略)|哪种(?:方法|策略)|什么策略/i;

function questionText(q) {
    if (!q || typeof q !== 'object') return '';
    return [q.content_en, q.content_cn, q.content, q.explanation_en, q.explanation_cn]
        .filter((part) => part != null)
        .join('\n');
}

function isMentalStrategyQuestion(q) {
    return STRATEGY_STEM.test(questionText(q));
}

function dropMentalStrategyQuestions(questions) {
    return (Array.isArray(questions) ? questions : []).filter((q) => !isMentalStrategyQuestion(q));
}

module.exports = {
    isMentalStrategyQuestion,
    dropMentalStrategyQuestions,
};
