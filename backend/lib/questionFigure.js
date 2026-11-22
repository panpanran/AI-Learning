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
    return null;
}

function kpIsColumnAddSub(kp) {
    if (!kp) return false;
    const blob = `${kp.name_cn || ''} ${kp.name_en || ''} ${kp.name || ''}`;
    // Not bare "竖式/规范" algorithm KPs (place value, mixed ops, etc.).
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

function synthesizeVertical(meta) {
    const nums = readNums(meta);
    if (nums.length < 2) return null;
    const type = String(meta.type || '').toLowerCase();
    let op = '+';
    if (type === 'subtraction' || type === 'subtract') op = '-';
    else if (type === 'addition' || type === 'add') op = '+';
    else if (meta.op === '+' || meta.op === '-') op = meta.op;
    else if (nums.length >= 2 && nums[0] > nums[1] && type.includes('sub')) op = '-';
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
    if (existing) {
        meta.figure = existing;
        q.metadata = meta;
        return q;
    }

    // Only synthesize for the dedicated KPs (not every addition/geometry item in the pack).
    const wantVertical = kpIsColumnAddSub(kpRow);
    const wantArea = kpIsPerimeterArea(kpRow);

    let fig = null;
    if (wantVertical) fig = synthesizeVertical(meta);
    if (!fig && wantArea) fig = synthesizeArea(meta);

    if (fig) {
        meta.figure = fig;
        q.metadata = meta;
    }
    return q;
}

module.exports = {
    parseFigure,
    ensureQuestionFigure,
    kpIsColumnAddSub,
    kpIsPerimeterArea,
    synthesizeVertical,
    synthesizeArea,
};
