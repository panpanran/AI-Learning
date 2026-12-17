'use strict';

const crypto = require('crypto');

const DIGITS = [1, 2, 3, 4, 6, 7, 8, 9];

function isRoundingLesson(kp) {
    const blob = [kp && kp.name_en, kp && kp.name_cn, kp && kp.description, kp && kp.unit_name_en, kp && kp.unit_name_cn]
        .filter((part) => part != null)
        .join(' ');
    return /nearest|\bround|四舍五入|最近/.test(blob);
}

function roundToPlace(n, place) {
    return Math.round(n / place) * place;
}

function threeDigitNumber(place, salt) {
    const hundreds = 1 + (Math.abs(salt) % 9);
    const deciding = DIGITS[Math.abs(salt * 3) % DIGITS.length];
    const other = DIGITS[Math.abs(salt * 5 + 1) % DIGITS.length];
    const tens = place === 100 ? deciding : other;
    const ones = place === 10 ? deciding : other;
    return hundreds * 100 + tens * 10 + ones;
}

function gridHash(contentEn, answerEn) {
    const payload = JSON.stringify({
        content_en: String(contentEn || '').trim(),
        answer_en: String(answerEn || '').trim(),
        type: 'grid_in',
    });
    return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

function buildClosedRoundingQuestion({ kp, place, salt, questionType }) {
    const n = threeDigitNumber(place, salt);
    const answer = String(roundToPlace(n, place));
    const placeEn = place === 10 ? 'ten' : 'hundred';
    const placeZh = place === 10 ? '十' : '百';
    const contentEn = `Round ${n} to the nearest ${placeEn}.`;
    const contentCn = `把 ${n} 四舍五入到最近的${placeZh}。`;
    const explanationEn = `${n} rounds to ${answer}.`;
    const explanationCn = `${n} 四舍五入到最近的${placeZh}是 ${answer}。`;
    const type = questionType === 'grid_in' ? 'grid_in' : 'mcq';
    const step = place;
    const opts = [answer, String(Number(answer) - step), String(Number(answer) + step), String(Number(answer) + step * 2)]
        .map((value) => String(Math.max(0, Number(value))));
    return {
        type,
        question_type: type,
        content_en: contentEn,
        content_cn: contentCn,
        options: type === 'grid_in' ? null : { en: opts, zh: opts },
        content_options_hash: type === 'grid_in'
            ? gridHash(contentEn, answer)
            : gridHash(`${contentEn}|${opts.join(',')}`, answer),
        answer_en: answer,
        answer_cn: answer,
        explanation_en: explanationEn,
        explanation_cn: explanationCn,
        knowledge_point_id: kp && kp.id != null ? Number(kp.id) : null,
        metadata: { type: 'other', nums: [n, place], context: 'round to nearest place' },
    };
}

function fillClosedRoundingGaps({ knowledgePoints, gridGap, mcqGap }) {
    const lessons = (Array.isArray(knowledgePoints) ? knowledgePoints : []).filter(isRoundingLesson);
    if (!lessons.length) return [];
    const out = [];
    const grids = Math.max(0, Number(gridGap) || 0);
    const mcqs = Math.max(0, Number(mcqGap) || 0);
    for (let i = 0; i < grids; i++) {
        out.push(buildClosedRoundingQuestion({
            kp: lessons[i % lessons.length],
            place: i % 2 === 0 ? 10 : 100,
            salt: 20 + i * 17,
            questionType: 'grid_in',
        }));
    }
    for (let i = 0; i < mcqs; i++) {
        out.push(buildClosedRoundingQuestion({
            kp: lessons[i % lessons.length],
            place: i % 2 === 0 ? 100 : 10,
            salt: 80 + i * 19,
            questionType: 'mcq',
        }));
    }
    return out;
}

module.exports = {
    isRoundingLesson,
    buildClosedRoundingQuestion,
    fillClosedRoundingGaps,
    roundToPlace,
};
