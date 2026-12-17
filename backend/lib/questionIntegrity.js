'use strict';

/**
 * Deterministic checks for questions that look finished but cannot be answered
 * fairly: missing charts, clock times stored as 1000, estimates that disagree
 * with the stated rounding, two options that are the same value, and a single
 * blank that accepts many numbers.
 *
 * mode "generate" drops items the authoring prompt already forbids, and fills
 * in a chart when the stem and the numbers already determine it.
 * mode "feedback" repairs a stored question when the arithmetic is unambiguous,
 * and otherwise reports a blocking issue so triage does not close the report.
 */

const crypto = require('crypto');

const CAE_FIELDS = [
    'content_cn', 'content_en', 'answer_cn', 'answer_en', 'explanation_cn', 'explanation_en',
];

function cloneQuestion(question) {
    const q = question && typeof question === 'object' ? question : {};
    let metadata = q.metadata;
    if (typeof metadata === 'string') {
        try { metadata = JSON.parse(metadata); } catch { metadata = null; }
    }
    let options = q.options;
    if (typeof options === 'string') {
        try { options = JSON.parse(options); } catch { options = null; }
    }
    return {
        ...q,
        metadata: metadata && typeof metadata === 'object' ? JSON.parse(JSON.stringify(metadata)) : metadata || null,
        options: options && typeof options === 'object' ? JSON.parse(JSON.stringify(options)) : options || null,
    };
}

function stemOf(q) {
    return `${q.content_en || ''} ${q.content_cn || ''}`;
}

function optionList(q, lang) {
    const options = q && q.options;
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
        return Array.isArray(options) ? options.map((x) => String(x)) : [];
    }
    const list = options[lang];
    return Array.isArray(list) ? list.map((x) => String(x)) : [];
}

function hasChoices(q) {
    return optionList(q, 'en').filter((s) => s.trim()).length >= 2
        || optionList(q, 'zh').filter((s) => s.trim()).length >= 2;
}

function looseNumber(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const text = String(value == null ? '' : value).trim().replace(/,/g, '').replace(/\s+/g, '');
    if (!text) return null;
    const frac = text.match(/^(-?\d+)\/(-?\d+)$/);
    if (frac) {
        const den = Number(frac[2]);
        if (!den) return null;
        return Number(frac[1]) / den;
    }
    if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
}

function sameNumber(a, b) {
    const na = looseNumber(a);
    const nb = looseNumber(b);
    if (na == null || nb == null) return false;
    return Math.abs(na - nb) < 1e-6;
}

function numsOf(q) {
    const meta = q.metadata && typeof q.metadata === 'object' ? q.metadata : null;
    if (!meta || !Array.isArray(meta.nums)) return [];
    return meta.nums.map((n) => Number(n)).filter((n) => Number.isFinite(n));
}

function chartKind(stem) {
    const kinds = [];
    if (/pie\s*chart|饼图/.test(stem)) kinds.push('pie');
    if (/line\s*(graph|chart)|折线/.test(stem)) kinds.push('line');
    if (/bar\s*(chart|graph)|柱状|条形图/.test(stem)) kinds.push('bar');
    return kinds.length === 1 ? kinds[0] : null;
}

function needsDataChart(stem) {
    const kind = chartKind(stem);
    if (!kind) return null;
    if (/what does|represent|表示什么|which type of (chart|graph)|what is a (bar|pie|line)|哪种图|什么是柱|什么是条形|什么是饼|什么是折线/.test(stem)) {
        return null;
    }
    if (/look(?:ing)? at|as shown|观察|看图|如图|y-axis|纵轴|显示|showing/.test(stem)) return kind;
    return null;
}

function hasChart(meta) {
    const chart = meta && meta.chart;
    if (!chart || typeof chart !== 'object') return false;
    const labels = Array.isArray(chart.labels) ? chart.labels : null;
    const values = Array.isArray(chart.values) ? chart.values : null;
    if (!labels || !values || labels.length < 2 || labels.length !== values.length) return false;
    return values.every((n) => Number.isFinite(Number(n)));
}

function usableCategoryLabels(labels) {
    if (!labels || labels.length < 2) return false;
    return labels.every((label) => {
        const s = String(label || '').trim();
        if (!s || s.length > 24) return false;
        if (/^\d/.test(s)) return false;
        if (/millimet|centimet|kilogram|degree|liter|litre|second|毫米|厘米|千克|升|度\b/i.test(s)) return false;
        return true;
    });
}

function monthLabels(q, count) {
    if (count !== 4) return null;
    const en = String(q.content_en || '');
    const cn = String(q.content_cn || '');
    if (/jan(?:uary)?\s*[-–]\s*apr|january through april/i.test(en)) return ['Jan', 'Feb', 'Mar', 'Apr'];
    if (/1\s*[-–到至]\s*4\s*月/.test(cn) || /1-4月/.test(cn)) return ['1月', '2月', '3月', '4月'];
    return null;
}

function shortUnit(answer) {
    const a = String(answer || '').toLowerCase();
    if (/millimet|毫米/.test(a)) return 'mm';
    if (/centimet|厘米/.test(a)) return 'cm';
    if (/kilogram|千克/.test(a)) return 'kg';
    if (/liter|litre|^升$|升/.test(a)) return 'L';
    if (/celsius|°c|摄氏/.test(a)) return '°C';
    return null;
}

function repairChart(q, stem) {
    const kind = needsDataChart(stem);
    if (!kind) return false;
    if (!q.metadata || typeof q.metadata !== 'object') q.metadata = {};
    if (hasChart(q.metadata)) return false;
    const values = numsOf(q);
    if (values.length < 2) return false;
    const fromOptions = optionList(q, 'en');
    let labels = null;
    if (fromOptions.length === values.length && usableCategoryLabels(fromOptions)) labels = fromOptions.map((s) => s.trim());
    if (!labels) labels = monthLabels(q, values.length);
    if (!labels || labels.length !== values.length) return false;
    const chart = { type: kind, labels, values };
    if (/rain|降雨|降水/.test(stem)) chart.title = 'Monthly rainfall';
    else if (/month|月/.test(stem)) chart.title = 'By month';
    if (/which unit|what unit|y-axis|纵轴|单位/.test(stem)) {
        const unit = shortUnit(q.answer_en) || shortUnit(q.answer_cn);
        if (unit) chart.yLabel = unit;
    }
    q.metadata.chart = chart;
    return true;
}

function isTimeStem(stem) {
    return /\d{1,2}:\d{2}/.test(stem) || /o'clock|arrive|几点/.test(stem);
}

function formatClock(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text || text.includes(':')) return null;
    const digits = text.replace(/\D/g, '');
    if (!/^\d{3,4}$/.test(digits)) return null;
    const padded = digits.padStart(4, '0');
    const hh = Number(padded.slice(0, 2));
    const mm = Number(padded.slice(2));
    if (hh > 23 || mm > 59) return null;
    return `${hh}:${String(mm).padStart(2, '0')}`;
}

function replaceClockToken(text, digits, clock) {
    if (!text || !digits) return text;
    return String(text).replace(new RegExp(`\\b${digits}\\b`, 'g'), clock);
}

function repairClock(q, stem) {
    if (!isTimeStem(stem)) return false;
    const clock = formatClock(q.answer_en) || formatClock(q.answer_cn);
    if (!clock) return false;
    const digits = clock.replace(':', '').replace(/^0/, '');
    q.answer_en = clock;
    q.answer_cn = clock;
    q.explanation_en = replaceClockToken(q.explanation_en, digits, clock);
    q.explanation_cn = replaceClockToken(q.explanation_cn, digits, clock);
    return true;
}

function isEstimateStem(stem) {
    if (/do not round|don't round|不要四舍五入|不要估算/i.test(stem)) return false;
    return /estimat|\brounding\b|四舍五入|估算/i.test(stem);
}

function isPlaceRoundingStem(stem) {
    return /\bnearest\s+(?:ten|hundred|thousand)\b|round(?:ing|ed|s)?\s+.{0,80}\bnearest\b|四舍五入|最近的[十百千]|到[十百千]位/i.test(String(stem || ''));
}

function statedPlace(stem) {
    const ten = /nearest ten|最近的十|到十位|nearest 10/i.test(stem);
    const hundred = /nearest hundred|最近的百|到百位|nearest 100/i.test(stem);
    const thousand = /nearest thousand|最近的千|到千位/i.test(stem);
    const hits = [ten ? 10 : null, hundred ? 100 : null, thousand ? 1000 : null].filter(Boolean);
    return hits.length === 1 ? hits[0] : null;
}

function operationOf(q, stem) {
    const type = String((q.metadata && q.metadata.type) || '').toLowerCase();
    if (type === 'multiplication' || /\bproduct\b|乘积|相乘/.test(stem)) return 'mul';
    if (type === 'division' || /quotient|除以|÷/.test(stem)) return 'div';
    if (type === 'subtraction' || /\bdifference\b|差是|subtract/.test(stem)) return 'sub';
    if (type === 'addition' || /\bsum\b|的和|相加/.test(stem)) return 'add';
    return null;
}

function roundToPlace(n, place) {
    return Math.round(n / place) * place;
}

function applyOp(op, rounded) {
    if (op === 'mul') return rounded.reduce((a, b) => a * b, 1);
    if (op === 'add') return rounded.reduce((a, b) => a + b, 0);
    if (op === 'sub' && rounded.length >= 2) return rounded[0] - rounded[1];
    if (op === 'div' && rounded.length >= 2 && rounded[1] !== 0) return rounded[0] / rounded[1];
    return null;
}

function closestChoices(list, value) {
    let best = Infinity;
    const ranked = [];
    for (const text of list) {
        const n = looseNumber(text);
        if (n == null) continue;
        const dist = Math.abs(n - value);
        ranked.push({ text, dist });
        if (dist < best) best = dist;
    }
    return ranked.filter((row) => Math.abs(row.dist - best) < 1e-6);
}

function placeWord(place, zh) {
    if (zh) return place === 10 ? '十' : place === 100 ? '百' : '千';
    return place === 10 ? 'ten' : place === 100 ? 'hundred' : 'thousand';
}

function opSymbol(op) {
    if (op === 'mul') return '×';
    if (op === 'add') return '+';
    if (op === 'sub') return '−';
    return '÷';
}

function writeEstimateExplanation(q, nums, place, rounded, value, op, closestEn) {
    const shown = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
    const steps = nums.map((n, i) => `${n} → ${rounded[i]}`).join(', ');
    const eq = `${rounded.join(` ${opSymbol(op)} `)} = ${shown}`;
    let en = `Round each number to the nearest ${placeWord(place, false)}: ${steps}. ${eq}.`;
    let zh = `把每个数四舍五入到最近的${placeWord(place, true)}：${steps}。${eq}。`;
    if (closestEn && !sameNumber(closestEn, value)) {
        en += ` The closest choice is ${closestEn}.`;
        zh += `选项里最接近的是 ${q.answer_cn || closestEn}。`;
    }
    q.explanation_en = en;
    q.explanation_cn = zh;
}

function repairEstimate(q, stem) {
    if (!isEstimateStem(stem)) return null;
    const place = statedPlace(stem);
    if (!place) return { blocking: { code: 'ambiguous_rounding', detail: 'The estimate does not say whether to round to the nearest ten, hundred, or thousand.' } };
    const nums = numsOf(q);
    const op = operationOf(q, stem);
    if (nums.length < 2 || !op) return null;
    const rounded = nums.map((n) => roundToPlace(n, place));
    const value = applyOp(op, rounded);
    if (value == null || !Number.isFinite(value)) return null;
    const en = optionList(q, 'en');
    const zh = optionList(q, 'zh');
    if (en.length >= 2) {
        const ties = closestChoices(en, value);
        if (ties.length >= 2) {
            return { blocking: { code: 'estimate_tie', detail: 'Two choices are equally close to the rounded result, so there is no single answer.' } };
        }
        if (ties.length === 1 && !sameNumber(q.answer_en, ties[0].text) && !sameNumber(q.answer_cn, ties[0].text)) {
            const idx = en.indexOf(ties[0].text);
            q.answer_en = ties[0].text;
            if (idx >= 0 && zh[idx]) q.answer_cn = zh[idx];
            writeEstimateExplanation(q, nums, place, rounded, value, op, q.answer_en);
            return { repair: 'estimate_answer' };
        }
        return null;
    }
    if (!sameNumber(q.answer_en, value) && !sameNumber(q.answer_cn, value)) {
        const shown = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
        q.answer_en = shown;
        q.answer_cn = shown;
        writeEstimateExplanation(q, nums, place, rounded, value, op, null);
        return { repair: 'estimate_answer' };
    }
    return null;
}

function isStrategyStem(stem) {
    return /mental strategy|口算策略|口算方法|快速计算|how to add quickly|which .+ strategy|哪种口算|哪种心算|best mental strategy/i.test(stem);
}

function strategyValue(text) {
    const en = String(text || '').trim();
    const addThen = en.match(/add\s+(-?\d[\d,]*)\s*\+\s*(-?\d[\d,]*)\s+then\s+(add|subtract)\s+(-?\d[\d,]*)\s*$/i);
    if (addThen) {
        const a = looseNumber(addThen[1]);
        const b = looseNumber(addThen[2]);
        const c = looseNumber(addThen[4]);
        if (a == null || b == null || c == null) return null;
        return /subtract/i.test(addThen[3]) ? a + b - c : a + b + c;
    }
    const zh = en.match(/(-?\d[\d,]*)\s*\+\s*(-?\d[\d,]*)\s*再(加|减)\s*(-?\d[\d,]*)\s*$/);
    if (zh) {
        const a = looseNumber(zh[1]);
        const b = looseNumber(zh[2]);
        const c = looseNumber(zh[4]);
        if (a == null || b == null || c == null) return null;
        return zh[3] === '减' ? a + b - c : a + b + c;
    }
    return null;
}

function repairStrategy(q, stem) {
    if (!isStrategyStem(stem)) return null;
    const nums = numsOf(q);
    const op = operationOf(q, stem);
    if (op !== 'add' || nums.length < 2) return null;
    const target = nums[0] + nums[1];
    const en = optionList(q, 'en');
    const zh = optionList(q, 'zh');
    const hits = [];
    en.forEach((text, idx) => {
        const value = strategyValue(text);
        if (value != null && Math.abs(value - target) < 1e-6) hits.push(idx);
    });
    if (hits.length >= 2) {
        return { blocking: { code: 'equivalent_strategies', detail: 'More than one mental strategy equals the same result.' } };
    }
    if (hits.length === 1) {
        const idx = hits[0];
        const current = strategyValue(q.answer_en);
        if (current == null || Math.abs(current - target) > 1e-6) {
            q.answer_en = en[idx];
            if (zh[idx]) q.answer_cn = zh[idx];
            q.explanation_en = `${en[idx]} equals ${target}. The other strategies do not.`;
            q.explanation_cn = `${zh[idx] || en[idx]} 的结果是 ${target}，其余策略不是。`;
            return { repair: 'strategy_answer' };
        }
    }
    return null;
}

function equivalentOptions(q) {
    const en = optionList(q, 'en');
    const seen = new Map();
    for (const text of en) {
        const n = looseNumber(text);
        if (n == null) continue;
        const key = String(Math.round(n * 1e9) / 1e9);
        const prev = seen.get(key);
        if (prev && prev !== text.trim()) return true;
        seen.set(key, text.trim());
    }
    return false;
}

function isOpenRange(q, stem) {
    if (hasChoices(q)) return false;
    const range = /greater than|less than|between|比\s*[\d,]+\s*大|比\s*[\d,]+\s*小/i.test(stem);
    const unique = /largest|smallest|greatest|least|最大|最小/i.test(stem);
    if (range && !unique) return true;
    return /find (?:a|any)\b[^.\n]{0,48}\bnumber that rounds|write one such|one such number|any number that rounds|写出一个|任意一个|一个这样的数/i.test(stem);
}

function questionHasOpenRange(q) {
    if (!q || typeof q !== 'object') return false;
    const stem = [q.content_en, q.content_cn, q.content].filter((part) => part != null).join('\n');
    return isOpenRange(q, stem);
}

function isDualAsk(stem) {
    const estimate = /estimat|估算|四舍五入/i.test(stem);
    const exact = /exact|准确/i.test(stem);
    if (estimate && exact) return true;
    const remainder = /remainder|还剩|剩下几/i.test(stem);
    const quotient = /quotient|整数商|填商|分到几/i.test(stem);
    return Boolean(remainder && quotient);
}

function explicitAnswerNumber(text) {
    const re = /(?:correct answer is|正确答案是|答案是)\s*(-?\d[\d,]*(?:\.\d+)?)(?![:/\d])/gi;
    let last = null;
    let match = re.exec(String(text || ''));
    while (match) {
        last = match[1];
        match = re.exec(String(text || ''));
    }
    return last;
}

function repairStatedResult(q) {
    const stated = explicitAnswerNumber(q.explanation_en) || explicitAnswerNumber(q.explanation_cn);
    if (!stated) return null;
    if (sameNumber(q.answer_en, stated) || sameNumber(q.answer_cn, stated)) return null;
    const en = optionList(q, 'en');
    const zh = optionList(q, 'zh');
    if (en.length >= 2) {
        const idx = en.findIndex((text) => sameNumber(text, stated));
        if (idx < 0) return { blocking: { code: 'answer_explanation_conflict', detail: 'The explanation names a result that is not the keyed answer or an option.' } };
        q.answer_en = en[idx];
        if (zh[idx]) q.answer_cn = zh[idx];
        return { repair: 'stated_result' };
    }
    const shown = String(stated).replace(/,/g, '');
    q.answer_en = shown;
    q.answer_cn = shown;
    return { repair: 'stated_result' };
}

function coerceMetadata(q) {
    if (typeof q.metadata === 'string') {
        try { q.metadata = JSON.parse(q.metadata); } catch { q.metadata = {}; }
    }
}

function assessAndRepair(question, { mode = 'feedback' } = {}) {
    const q = mode === 'generate' ? (question && typeof question === 'object' ? question : {}) : cloneQuestion(question);
    coerceMetadata(q);
    const repairs = [];
    const blocking = [];
    const stem = stemOf(q);

    if (repairChart(q, stem)) repairs.push('chart');
    if (repairClock(q, stem)) repairs.push('clock');

    if (mode === 'feedback') {
        const estimate = repairEstimate(q, stem);
        if (estimate && estimate.repair) repairs.push(estimate.repair);
        if (estimate && estimate.blocking) blocking.push(estimate.blocking);
        const strategy = repairStrategy(q, stem);
        if (strategy && strategy.repair) repairs.push(strategy.repair);
        if (strategy && strategy.blocking) blocking.push(strategy.blocking);
        const stated = repairStatedResult(q);
        if (stated && stated.repair) repairs.push(stated.repair);
        if (stated && stated.blocking) blocking.push(stated.blocking);
    }

    if (needsDataChart(stem) && !hasChart(q.metadata)) {
        blocking.push({ code: 'missing_chart', detail: 'The question tells the student to read a chart, but no chart is stored.' });
    }
    if (equivalentOptions(q)) {
        blocking.push({ code: 'equivalent_options', detail: 'Two options are the same value, so more than one choice is correct.' });
    }
    if (isOpenRange(q, stem)) {
        blocking.push({ code: 'open_range', detail: 'Any number in the range is correct, but the question stores only one.' });
    }
    if (isDualAsk(stem)) {
        blocking.push({ code: 'dual_ask', detail: 'The question asks for two different results but stores one answer.' });
    }
    if (mode === 'generate' && isEstimateStem(stem) && !isPlaceRoundingStem(stem)) {
        blocking.push({ code: 'forbidden_estimate', detail: 'New questions ask for an exact result, not an estimate.' });
    }
    if (mode === 'generate' && isStrategyStem(stem)) {
        blocking.push({ code: 'forbidden_strategy', detail: 'New questions ask for the result, not a mental strategy.' });
    }

    return { question: q, repairs, blocking };
}

function contentOptionsHash(q) {
    const content = String((q && q.content_en) || '').trim();
    if (!hasChoices(q)) {
        const payload = JSON.stringify({
            content_en: content,
            answer_en: String((q && q.answer_en) || '').trim(),
            type: 'grid_in',
        });
        return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
    }
    const options = optionList(q, 'en').map((s) => s.trim()).filter(Boolean);
    const payload = JSON.stringify({ content_en: content, options });
    return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

function integrityReason(report) {
    const parts = [];
    if (report.repairs.includes('chart')) parts.push('Added the missing chart from the question data.');
    if (report.repairs.includes('clock')) parts.push('Stored the time as a clock time.');
    if (report.repairs.includes('estimate_answer')) parts.push('Corrected the estimate so it matches the stated rounding.');
    if (report.repairs.includes('strategy_answer')) parts.push('The keyed strategy did not equal the sum; switched to the option that does.');
    if (report.repairs.includes('stated_result')) parts.push('The explanation named a different result from the keyed answer.');
    for (const issue of report.blocking || []) {
        if (issue && issue.detail) parts.push(issue.detail);
    }
    return parts.join(' ').slice(0, 500);
}

module.exports = {
    CAE_FIELDS,
    cloneQuestion,
    assessAndRepair,
    contentOptionsHash,
    integrityReason,
    looseNumber,
    questionHasOpenRange,
    sameNumber,
    strategyValue,
};
