import { describe, expect, it } from 'vitest'
import { parseQuestionFigure } from './parseQuestionFigure'

describe('parseQuestionFigure', () => {
    it('parses vertical_arith from top/bottom or nums', () => {
        expect(parseQuestionFigure({
            figure: { kind: 'vertical_arith', op: 'add', top: '456', bottom: '378' },
        })).toEqual({ kind: 'vertical_arith', op: 'add', top: '456', bottom: '378', unit: null })

        expect(parseQuestionFigure({
            figure: { kind: 'vertical_arith', op: 'sub', nums: [642, 159] },
        })).toEqual({ kind: 'vertical_arith', op: 'sub', top: '642', bottom: '159', unit: null })
    })

    it('parses rectangle / triangle / circle with labels', () => {
        expect(parseQuestionFigure({
            figure: { kind: 'rectangle', length: 8, width: 3, unit: 'cm', ask: 'area' },
        })?.kind).toBe('rectangle')

        expect(parseQuestionFigure({
            figure: { kind: 'triangle', base: 6, height: 4, unit: 'cm' },
        })).toMatchObject({ kind: 'triangle', base: 6, height: 4 })

        expect(parseQuestionFigure({
            figure: { kind: 'circle', radius: 5, unit: 'cm' },
        })).toMatchObject({ kind: 'circle', radius: 5, diameter: null })

        expect(parseQuestionFigure({
            figure: { kind: 'shape_pair', a: { width: 8, height: 5 }, b: { width: 4, height: 3 } },
        })).toEqual({
            kind: 'shape_pair',
            a: { width: 8, height: 5 },
            b: { width: 4, height: 3 },
        })
    })

    it('rejects invalid or unknown figures', () => {
        expect(parseQuestionFigure({ figure: { kind: 'photo', url: 'http://x' } })).toBeNull()
        expect(parseQuestionFigure({ figure: { kind: 'vertical_arith', op: 'add', top: '12a', bottom: '3' } })).toBeNull()
        expect(parseQuestionFigure({ figure: { kind: 'circle' } })).toBeNull()
        expect(parseQuestionFigure({ figure: { kind: 'shape_pair', a: { width: 8, height: 5 } } })).toBeNull()
        expect(parseQuestionFigure(null)).toBeNull()
    })
})
