'use strict';

/**
 * Server-side figure validation + synthesis when the LLM omits metadata.figure.
 * Mirrors frontend parseQuestionFigure kinds used by QuestionFigure.tsx.
 */

function isFiniteNum(n) {
    return typeof n === 'number' && Number.isFinite(n);
}

function parseFigure(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const kind = String(raw.kind || '').trim().toLowerCase();
    if (kind === 'vertical_arith') {
        const top = Number(raw.top);
        const bottom = Number(raw.bottom);
        const op = String(raw.op || '').trim();
        if (!isFiniteNum(top) || !isFiniteNum(bottom)) return null;
        if (op !== '+' && op !== '-') return null;
        return {
            kind: 'vertical_arith',
            top,
            bottom,
            op,
            show_result: Boolean(raw.show_result),
            result: isFiniteNum(Number(raw.result)) ? Number(raw.result) : undefined,
            unit: raw.unit != null ? String(raw.unit) : undefined,
        };
    }
    if (kind === 'rectangle' || kind === 'square') {
        const length = Number(raw.length != null ? raw.length : raw.side);
        const width = Number(raw.width != null ? raw.width : raw.side);
        if (!isFiniteNum(length) || !isFiniteNum(width) || length <= 0 || width <= 0) return null;
        return {
            kind: kind === 'square' ? 'square' : 'rectangle',
            length,
            width,
            unit: raw.unit != null ? String(raw.unit) : 'cm',
            label: raw.label != null ? String(raw.label) : undefined,
        };
    }
    if (kind === 'triangle') {
        const base = Number(raw.base);
        const height = Number(raw.height);
        if (!isFiniteNum(base) || !isFiniteNum(height) || base <= 0 || height <= 0) return null;
        return {
            kind: 'triangle',
            base,
            height,
            unit: raw.unit != null ? String(raw.unit) : 'cm',
            label: raw.label != null ? String(raw.label) : undefined,
        };
    }
    if (kind === 'circle') {
        const radius = Number(raw.radius != null ? raw.radius : (isFiniteNum(Number(raw.diameter)) ? Number(raw.diameter) / 2 : NaN));
        if (!isFiniteNum(radius) || radius <= 0) return null;
        return {
            kind: 'circle',
            radius,
            unit: raw.unit != null ? String(raw.unit) : 'cm',
            label: raw.label != null ? String(raw.label) : undefined,
        };
    }
    if (kind === 'shape_pair') {
        const a = parsePairSide(raw.a);
        const b = parsePairSide(raw.b);
        if (!a || !b) return null;
        return { kind: 'shape_pair', a, b };
    }
    return null;
}

function parsePairSide(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const width = Number(raw.width != null ? raw.width : raw.w);
    const height = Number(raw.height != null ? raw.height : raw.h);
    if (!isFiniteNum(width) || !isFiniteNum(height) || width <= 0 || height <= 0) return null;
    return { width, height };
}

function questionStem(q) {
    return `${(q && q.content_en) || ''} ${(q && q.content_cn) || ''}`;
}

function asksToLookAtTwoShapes(q) {
    const stem = questionStem(q);
    if (!/(look(ing)? at|observe|观察|目测)/i.test(stem)) return false;
    if (!/(two (shapes|figures|rugs)|两个(形状|图形)|两[块张个].{0,12}(地毯|形状|图形))/i.test(stem)) return false;
    if (!/(which|哪)/i.test(stem)) return false;
    if (/\d+\s*(unit squares?|squares?|cm|square centimeters?|方格|平方)/i.test(stem)) return false;
    if (/\bif\b|如果/i.test(stem)) return false;
    return true;
}

function comparedSide(q) {
    const answerEn = String((q && q.answer_en) || '').trim();
    const answerCn = String((q && q.answer_cn) || '').trim();
    if (/^(shape|figure|rug)\s*a$/i.test(answerEn) || /^(形状|图形|地毯)\s*A$/.test(answerCn)) return 'a';
    if (/^(shape|figure|rug)\s*b$/i.test(answerEn) || /^(形状|图形|地毯)\s*B$/.test(answerCn)) return 'b';
    if (/^(they are the same size|same size|the same size)$/i.test(answerEn) || /^(一样大|同样大)$/.test(answerCn)) return 'same';
    return null;
}

function optionTexts(q) {
    const opts = q && q.options;
    if (Array.isArray(opts)) return opts.map((item) => String(item || ''));
    if (opts && typeof opts === 'object') {
        const en = Array.isArray(opts.en) ? opts.en : [];
        const zh = Array.isArray(opts.zh) ? opts.zh : [];
        return en.concat(zh).map((item) => String(item || ''));
    }
    return [];
}

function optionsNameBothShapes(q) {
    const blob = optionTexts(q).join(' | ');
    const hasA = /shape\s*a|figure\s*a|rug\s*a|形状\s*A|图形\s*A|地毯\s*A/i.test(blob);
    const hasB = /shape\s*b|figure\s*b|rug\s*b|形状\s*B|图形\s*B|地毯\s*B/i.test(blob);
    return hasA && hasB;
}

function synthesizeShapePair(q) {
    const side = comparedSide(q);
    if (!side) return null;
    const large = { width: 8, height: 5 };
    const small = { width: 4, height: 3 };
    const equal = { width: 5, height: 4 };
    if (side === 'a') return { kind: 'shape_pair', a: large, b: small };
    if (side === 'b') return { kind: 'shape_pair', a: small, b: large };
    return { kind: 'shape_pair', a: equal, b: equal };
}

function attachShapePair(q) {
    if (!q || typeof q !== 'object') return;
    const meta = (q.metadata && typeof q.metadata === 'object' && !Array.isArray(q.metadata))
        ? { ...q.metadata }
        : {};
    const existing = parseFigure(meta.figure);
    if (existing && existing.kind === 'shape_pair') {
        meta.figure = existing;
        q.metadata = meta;
        return;
    }
    if (!asksToLookAtTwoShapes(q)) return;
    const fig = synthesizeShapePair(q);
    if (!fig) return;
    meta.figure = fig;
    q.metadata = meta;
}

function questionMissingRequiredVisual(q) {
    if (!asksToLookAtTwoShapes(q)) return false;
    if (!comparedSide(q) && !optionsNameBothShapes(q)) return false;
    const fig = q && q.metadata ? parseFigure(q.metadata.figure) : null;
    return !fig;
}

function stampStoredQuestionFigure(row) {
    if (!row || typeof row !== 'object') return row;
    const q = {
        content_en: row.content_en,
        content_cn: row.content_cn,
        answer_en: row.answer_en,
        answer_cn: row.answer_cn,
        options: row.options,
        metadata: row.metadata,
    };
    const kpRow = (row.knowledge_point_name_cn || row.knowledge_point_name_en)
        ? { name_cn: row.knowledge_point_name_cn, name_en: row.knowledge_point_name_en }
        : null;
    ensureQuestionFigure(q, { kpRow });
    return { ...row, metadata: q.metadata };
}

function kpBlob(kp) {
    if (!kp) return '';
    return `${kp.name_cn || ''} ${kp.name_en || ''} ${kp.name || ''}`;
}

function kpIsSubtractionWithin1000(kp) {
    return /1000以内的减法|subtraction within 1000/i.test(kpBlob(kp));
}

function kpIsColumnAddSub(kp) {
    if (!kp) return false;
    const blob = kpBlob(kp);
    // Not bare "竖式/规范" algorithm KPs (place value, mixed ops, etc.).
    if (kpIsSubtractionWithin1000(kp)) return true;
    if (/三位数加减/.test(blob)) return true;
    return /three-digit.*(add|sub)|3-digit add\/sub|column.*(add|sub)/i.test(blob);
}

function kpIsPerimeterArea(kp) {
    if (!kp) return false;
    const blob = `${kp.name_cn || ''} ${kp.name_en || ''} ${kp.name || ''}`;
    return /周长与面积|perimeter\s*&\s*area|perimeter and area/i.test(blob);
}

function readNums(meta) {
    const nums = meta && Array.isArray(meta.nums) ? meta.nums.map(Number).filter(isFiniteNum) : [];
    return nums;
}

function arithOp(meta) {
    const type = String((meta && meta.type) || '').toLowerCase().trim();
    if (type === 'subtraction' || type === 'subtract' || type === 'sub' || type === '-' || type.startsWith('sub')) return '-';
    if (type === 'addition' || type === 'add' || type === '+') return '+';
    return null;
}

function isThreeDigitPair(nums) {
    if (!nums || nums.length < 2) return false;
    for (const n of nums.slice(0, 2)) {
        if (!isFiniteNum(n) || n !== Math.trunc(n)) return false;
        const abs = Math.abs(n);
        if (abs < 100 || abs > 999) return false;
    }
    return true;
}

function isWithin1000SubtractionPair(nums) {
    if (!nums || nums.length < 2) return false;
    const top = nums[0];
    const bottom = nums[1];
    if (!isFiniteNum(top) || !isFiniteNum(bottom)) return false;
    if (top !== Math.trunc(top) || bottom !== Math.trunc(bottom)) return false;
    if (top < 0 || top > 1000 || bottom < 0 || bottom > 1000) return false;
    return top >= bottom;
}

function synthesizeVertical(meta, { forceSub = false } = {}) {
    const nums = readNums(meta);
    if (forceSub) {
        if (arithOp(meta) === '+') return null;
        if (!isWithin1000SubtractionPair(nums)) return null;
        return {
            kind: 'vertical_arith',
            top: nums[0],
            bottom: nums[1],
            op: '-',
            show_result: false,
            unit: meta.unit != null ? String(meta.unit) : undefined,
        };
    }
    const op = arithOp(meta);
    if (!op || !isThreeDigitPair(nums)) return null;
    return {
        kind: 'vertical_arith',
        top: nums[0],
        bottom: nums[1],
        op,
        show_result: false,
        unit: meta.unit != null ? String(meta.unit) : undefined,
    };
}

function synthesizeArea(meta) {
    const nums = readNums(meta);
    const type = String(meta.type || '').toLowerCase();
    if (type === 'triangle' || (meta.shape && String(meta.shape).toLowerCase() === 'triangle')) {
        if (nums.length >= 2 && nums[0] > 0 && nums[1] > 0) {
            return {
                kind: 'triangle',
                base: nums[0],
                height: nums[1],
                unit: meta.unit != null ? String(meta.unit) : 'cm',
            };
        }
        return null;
    }
    if (nums.length >= 2 && nums[0] > 0 && nums[1] > 0) {
        const a = nums[0];
        const b = nums[1];
        if (a === b) {
            return { kind: 'square', length: a, width: b, unit: meta.unit != null ? String(meta.unit) : 'cm' };
        }
        return { kind: 'rectangle', length: Math.max(a, b), width: Math.min(a, b), unit: meta.unit != null ? String(meta.unit) : 'cm' };
    }
    if (nums.length === 1 && nums[0] > 0) {
        return { kind: 'square', length: nums[0], width: nums[0], unit: meta.unit != null ? String(meta.unit) : 'cm' };
    }
    return null;
}

/**
 * Ensure q.metadata.figure is present when the KP / type implies a diagram.
 * Mutates a shallow copy of metadata; returns the question object (same ref, metadata maybe replaced).
 */
function ensureQuestionFigure(q, { kpRow = null } = {}) {
    if (!q || typeof q !== 'object') return q;
    const meta = (q.metadata && typeof q.metadata === 'object' && !Array.isArray(q.metadata))
        ? { ...q.metadata }
        : {};
    const existing = parseFigure(meta.figure);
    const forceSub = kpIsSubtractionWithin1000(kpRow);
    const wantVertical = kpIsColumnAddSub(kpRow);
    const wantArea = kpIsPerimeterArea(kpRow);

    if (wantVertical) {
        const fig = synthesizeVertical(meta, { forceSub });
        if (fig) meta.figure = fig;
        else if (!forceSub && existing && existing.kind === 'vertical_arith' && arithOp(meta) && isThreeDigitPair(readNums(meta).length >= 2 ? readNums(meta) : [existing.top, existing.bottom])) {
            existing.op = arithOp(meta);
            meta.figure = existing;
        } else {
            delete meta.figure;
        }
        meta.form = 'vertical_arith';
        q.metadata = meta;
        attachShapePair(q);
        return q;
    }

    if (wantArea) {
        if (existing && existing.kind !== 'vertical_arith') {
            meta.figure = existing;
        } else {
            const fig = synthesizeArea(meta);
            if (fig) meta.figure = fig;
            else delete meta.figure;
        }
        meta.form = 'area_figure';
        q.metadata = meta;
        attachShapePair(q);
        return q;
    }

    // Not a column or area KP: drop a plus-sign column drawn on division and similar items.
    if (existing && existing.kind === 'vertical_arith') {
        delete meta.figure;
    } else if (existing) {
        meta.figure = existing;
    }
    meta.form = 'plain';
    q.metadata = meta;
    attachShapePair(q);
    return q;
}

module.exports = {
    parseFigure,
    ensureQuestionFigure,
    questionMissingRequiredVisual,
    stampStoredQuestionFigure,
    kpIsColumnAddSub,
    kpIsSubtractionWithin1000,
    kpIsPerimeterArea,
    synthesizeVertical,
    synthesizeArea,
    synthesizeShapePair,
    arithOp,
    isThreeDigitPair,
};
