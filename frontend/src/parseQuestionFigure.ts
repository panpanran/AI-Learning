export type FigureKind = 'vertical_arith' | 'rectangle' | 'square' | 'triangle' | 'circle' | 'shape_pair'

export type VerticalArithFigure = {
    kind: 'vertical_arith'
    op: 'add' | 'sub'
    top: string
    bottom: string
    unit?: string | null
}

export type RectFigure = {
    kind: 'rectangle' | 'square'
    length: number
    width: number
    unit: string
    ask?: 'area' | 'perimeter'
}

export type TriangleFigure = {
    kind: 'triangle'
    base: number
    height: number
    unit: string
    ask?: 'area'
}

export type CircleFigure = {
    kind: 'circle'
    radius: number | null
    diameter: number | null
    unit: string
    ask?: 'radius' | 'diameter' | 'circumference'
}

export type ShapePairSide = {
    width: number
    height: number
}

export type ShapePairFigure = {
    kind: 'shape_pair'
    a: ShapePairSide
    b: ShapePairSide
}

export type QuestionFigureSpec = VerticalArithFigure | RectFigure | TriangleFigure | CircleFigure | ShapePairFigure

function asRecord(v: unknown): Record<string, unknown> | null {
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function finiteNumber(v: unknown): number | null {
    if (typeof v === 'number' && Number.isFinite(v)) return v
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
    return null
}

function digitString(v: unknown): string | null {
    const s = String(v ?? '').trim()
    if (!/^\d+$/.test(s)) return null
    return s
}

function unitOf(v: unknown, fallback = 'cm'): string {
    const s = String(v ?? '').trim()
    return s || fallback
}

export function parseQuestionFigure(metadata: unknown): QuestionFigureSpec | null {
    const root = asRecord(metadata)
    if (!root) return null
    const fig = asRecord(root.figure)
    if (!fig) return null
    const kind = String(fig.kind || '').trim().toLowerCase()

    if (kind === 'vertical_arith' || kind === 'vertical' || kind === 'column_arith') {
        const opRaw = String(fig.op || fig.operator || '').trim().toLowerCase()
        const op = opRaw === 'add' || opRaw === '+' || opRaw === 'addition'
            ? 'add'
            : opRaw === 'sub' || opRaw === '-' || opRaw === 'subtract' || opRaw === 'subtraction'
                ? 'sub'
                : null
        if (!op) return null
        let top = digitString(fig.top)
        let bottom = digitString(fig.bottom)
        if ((!top || !bottom) && Array.isArray(fig.nums) && fig.nums.length >= 2) {
            top = digitString(fig.nums[0])
            bottom = digitString(fig.nums[1])
        }
        if (!top || !bottom) return null
        return {
            kind: 'vertical_arith',
            op,
            top,
            bottom,
            unit: fig.unit != null && String(fig.unit).trim() ? String(fig.unit).trim() : null,
        }
    }

    if (kind === 'rectangle' || kind === 'square') {
        const length = finiteNumber(fig.length ?? fig.l ?? fig.side)
        const width = finiteNumber(fig.width ?? fig.w ?? (kind === 'square' ? length : null))
        if (length == null || width == null || length <= 0 || width <= 0) return null
        const askRaw = String(fig.ask || 'area').toLowerCase()
        const ask = askRaw === 'perimeter' ? 'perimeter' : 'area'
        return { kind, length, width: kind === 'square' ? length : width, unit: unitOf(fig.unit), ask }
    }

    if (kind === 'triangle') {
        const base = finiteNumber(fig.base ?? fig.b)
        const height = finiteNumber(fig.height ?? fig.h)
        if (base == null || height == null || base <= 0 || height <= 0) return null
        return { kind: 'triangle', base, height, unit: unitOf(fig.unit), ask: 'area' }
    }

    if (kind === 'circle') {
        const radius = finiteNumber(fig.radius ?? fig.r)
        const diameter = finiteNumber(fig.diameter ?? fig.d)
        if ((radius == null || radius <= 0) && (diameter == null || diameter <= 0)) return null
        const askRaw = String(fig.ask || '').toLowerCase()
        const ask = askRaw === 'diameter' || askRaw === 'circumference' || askRaw === 'radius'
            ? askRaw
            : undefined
        return {
            kind: 'circle',
            radius: radius != null && radius > 0 ? radius : null,
            diameter: diameter != null && diameter > 0 ? diameter : null,
            unit: unitOf(fig.unit),
            ask,
        }
    }

    if (kind === 'shape_pair') {
        const a = parsePairSide(fig.a)
        const b = parsePairSide(fig.b)
        if (!a || !b) return null
        return { kind: 'shape_pair', a, b }
    }

    return null
}

function parsePairSide(raw: unknown): { width: number; height: number } | null {
    const side = asRecord(raw)
    if (!side) return null
    const width = finiteNumber(side.width ?? side.w)
    const height = finiteNumber(side.height ?? side.h)
    if (width == null || height == null || width <= 0 || height <= 0) return null
    return { width, height }
}
