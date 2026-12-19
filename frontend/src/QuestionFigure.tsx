import React from 'react'
import type { QuestionFigureSpec } from './parseQuestionFigure'

function VerticalArith({ spec }: { spec: Extract<QuestionFigureSpec, { kind: 'vertical_arith' }> }) {
    const width = Math.max(spec.top.length, spec.bottom.length) + 2
    const pad = (s: string) => s.padStart(width, ' ')
    const op = spec.op === 'add' ? '+' : '−'
    return (
        <pre
            className="question-figure-vertical"
            aria-label={spec.op === 'add' ? 'vertical addition' : 'vertical subtraction'}
            style={{
                margin: '10px 0 0',
                padding: '10px 14px',
                display: 'inline-block',
                background: '#f7fafc',
                border: '1px solid #d9e2ec',
                borderRadius: 10,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                fontSize: 20,
                lineHeight: 1.35,
                letterSpacing: '0.06em',
                whiteSpace: 'pre',
            }}
        >
            {`  ${pad(spec.top)}\n${op} ${pad(spec.bottom)}\n${'─'.repeat(width + 2)}`}
        </pre>
    )
}

function RectFigure({ spec }: { spec: Extract<QuestionFigureSpec, { kind: 'rectangle' | 'square' }> }) {
    const unit = spec.unit || 'cm'
    const labelL = `${spec.length} ${unit}`
    const labelW = `${spec.width} ${unit}`
    return (
        <svg viewBox="0 0 280 180" width="280" height="180" role="img" aria-label={`rectangle ${labelL} by ${labelW}`} style={{ marginTop: 10, maxWidth: '100%' }}>
            <rect x="50" y="40" width="180" height="100" fill="#eef5ff" stroke="#2b6cb0" strokeWidth="3" rx="4" />
            <text x="140" y="30" textAnchor="middle" fontSize="14" fill="#1a365d">{labelL}</text>
            <text x="245" y="95" textAnchor="start" fontSize="14" fill="#1a365d">{labelW}</text>
            <line x1="50" y1="28" x2="230" y2="28" stroke="#4a5568" strokeWidth="1" />
            <line x1="242" y1="40" x2="242" y2="140" stroke="#4a5568" strokeWidth="1" />
        </svg>
    )
}

function TriangleFigure({ spec }: { spec: Extract<QuestionFigureSpec, { kind: 'triangle' }> }) {
    const unit = spec.unit || 'cm'
    return (
        <svg viewBox="0 0 280 190" width="280" height="190" role="img" aria-label={`triangle base ${spec.base} height ${spec.height}`} style={{ marginTop: 10, maxWidth: '100%' }}>
            <polygon points="40,150 240,150 140,40" fill="#f0fff4" stroke="#276749" strokeWidth="3" />
            <line x1="140" y1="40" x2="140" y2="150" stroke="#c53030" strokeWidth="2" strokeDasharray="5 4" />
            <text x="150" y="100" fontSize="13" fill="#c53030">{`h=${spec.height} ${unit}`}</text>
            <text x="140" y="172" textAnchor="middle" fontSize="14" fill="#1a365d">{`base ${spec.base} ${unit}`}</text>
        </svg>
    )
}

function CircleFigure({ spec }: { spec: Extract<QuestionFigureSpec, { kind: 'circle' }> }) {
    const unit = spec.unit || 'cm'
    const r = spec.radius != null ? spec.radius : (spec.diameter != null ? spec.diameter / 2 : 0)
    const d = spec.diameter != null ? spec.diameter : (spec.radius != null ? spec.radius * 2 : 0)
    const label = spec.radius != null
        ? `r=${spec.radius} ${unit}`
        : `d=${spec.diameter} ${unit}`
    return (
        <svg viewBox="0 0 240 220" width="240" height="220" role="img" aria-label={`circle ${label}`} style={{ marginTop: 10, maxWidth: '100%' }}>
            <circle cx="120" cy="110" r="70" fill="#faf5ff" stroke="#6b46c1" strokeWidth="3" />
            <line x1="120" y1="110" x2="190" y2="110" stroke="#c53030" strokeWidth="2" />
            <circle cx="120" cy="110" r="3" fill="#c53030" />
            <text x="150" y="102" fontSize="13" fill="#c53030">{label}</text>
            {spec.diameter != null || spec.ask === 'diameter' ? (
                <text x="120" y="200" textAnchor="middle" fontSize="12" fill="#4a5568">{`d=${d} ${unit}`}</text>
            ) : (
                <text x="120" y="200" textAnchor="middle" fontSize="12" fill="#4a5568">{`r=${r} ${unit}`}</text>
            )}
        </svg>
    )
}

function ShapePairFigure({ spec }: { spec: Extract<QuestionFigureSpec, { kind: 'shape_pair' }> }) {
    const area = (side: { width: number; height: number }) => side.width * side.height
    const maxArea = Math.max(area(spec.a), area(spec.b), 1)
    const sizeOf = (side: { width: number; height: number }) => {
        const scale = 108 / Math.sqrt(maxArea)
        return {
            w: Math.max(42, side.width * scale),
            h: Math.max(32, side.height * scale),
        }
    }
    const a = sizeOf(spec.a)
    const b = sizeOf(spec.b)
    const baseY = 148
    return (
        <svg
            viewBox="0 0 360 190"
            width="360"
            height="190"
            role="img"
            aria-label="Shape A and Shape B"
            style={{ marginTop: 10, maxWidth: '100%' }}
        >
            <rect x={90 - a.w / 2} y={baseY - a.h} width={a.w} height={a.h} fill="#eef5ff" stroke="#2b6cb0" strokeWidth="3" rx="4" />
            <text x="90" y="172" textAnchor="middle" fontSize="16" fill="#1a365d">A</text>
            <rect x={270 - b.w / 2} y={baseY - b.h} width={b.w} height={b.h} fill="#fff5f5" stroke="#c53030" strokeWidth="3" rx="4" />
            <text x="270" y="172" textAnchor="middle" fontSize="16" fill="#1a365d">B</text>
        </svg>
    )
}

export default function QuestionFigure({ spec }: { spec: QuestionFigureSpec | null }) {
    if (!spec) return null
    if (spec.kind === 'vertical_arith') return <VerticalArith spec={spec} />
    if (spec.kind === 'rectangle' || spec.kind === 'square') return <RectFigure spec={spec} />
    if (spec.kind === 'triangle') return <TriangleFigure spec={spec} />
    if (spec.kind === 'circle') return <CircleFigure spec={spec} />
    if (spec.kind === 'shape_pair') return <ShapePairFigure spec={spec} />
    return null
}
