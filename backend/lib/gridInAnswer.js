'use strict';

/**
 * FS-20261024-math-grid-in — deterministic numeric compare (no LLM).
 * Accepts integers, decimals, fractions (a/b), and negatives.
 */

function toAsciiMath(raw) {
    let s = String(raw ?? '').trim();
    s = s.replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30));
    s = s.replace(/\uFF0B/g, '+').replace(/\uFF0D|\u2212/g, '-').replace(/\uFF0F/g, '/').replace(/\uFF0E/g, '.');
    s = s.replace(/,/g, '').replace(/\s+/g, '');
    if (s.startsWith('+')) s = s.slice(1);
    return s;
}

function bigintGcd(a, b) {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y) {
        const t = y;
        y = x % y;
        x = t;
    }
    return x || 1n;
}

function reduce(num, den) {
    if (den === 0n) return null;
    if (den < 0n) {
        num = -num;
        den = -den;
    }
    const g = bigintGcd(num, den);
    return { num: num / g, den: den / g };
}

function parseIntToken(tok) {
    if (!/^-?\d+$/.test(tok)) return null;
    return BigInt(tok);
}

function parseDecimalToken(tok) {
    if (!/^-?\d+(\.\d+)?$/.test(tok)) return null;
    const neg = tok.startsWith('-');
    const body = neg ? tok.slice(1) : tok;
    if (!body.includes('.')) {
        const n = parseIntToken(neg ? `-${body}` : body);
        return n == null ? null : { num: n, den: 1n };
    }
    const [whole, frac = ''] = body.split('.');
    if (!/^\d+$/.test(whole) || !/^\d+$/.test(frac)) return null;
    const den = 10n ** BigInt(frac.length);
    let num = BigInt(whole || '0') * den + BigInt(frac || '0');
    if (neg) num = -num;
    return reduce(num, den);
}

/**
 * @returns {{ num: bigint, den: bigint } | null}
 */
function parseRational(raw) {
    const s = toAsciiMath(raw);
    if (!s) return null;

    if (s.includes('/')) {
        const parts = s.split('/');
        if (parts.length !== 2) return null;
        const left = parseDecimalToken(parts[0]);
        const right = parseDecimalToken(parts[1]);
        if (!left || !right || right.num === 0n) return null;
        return reduce(left.num * right.den, left.den * right.num);
    }

    return parseDecimalToken(s);
}

function normalizeGridInAnswer(raw) {
    const r = parseRational(raw);
    if (!r) return toAsciiMath(raw);
    if (r.den === 1n) return r.num.toString();
    return `${r.num.toString()}/${r.den.toString()}`;
}

function gridInAnswersEqual(a, b) {
    const ra = parseRational(a);
    const rb = parseRational(b);
    if (ra && rb) {
        return ra.num === rb.num && ra.den === rb.den;
    }
    const sa = toAsciiMath(a);
    const sb = toAsciiMath(b);
    if (!sa || !sb) return false;
    return sa === sb;
}

function isGridInType(type) {
    const t = String(type || '').trim().toLowerCase();
    return t === 'grid_in' || t === 'grid-in';
}

module.exports = {
    toAsciiMath,
    parseRational,
    normalizeGridInAnswer,
    gridInAnswersEqual,
    isGridInType,
};
