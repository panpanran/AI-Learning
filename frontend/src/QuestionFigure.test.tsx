/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import QuestionFigure from './QuestionFigure'

describe('QuestionFigure', () => {
    it('draws Shape A larger than Shape B for a comparison pair', () => {
        const { container } = render(
            <QuestionFigure spec={{
                kind: 'shape_pair',
                a: { width: 8, height: 5 },
                b: { width: 4, height: 3 },
            }} />
        )
        expect(screen.getByRole('img', { name: 'Shape A and Shape B' })).toBeTruthy()
        const rects = container.querySelectorAll('rect')
        expect(rects).toHaveLength(2)
        const area = (el: Element) => Number(el.getAttribute('width')) * Number(el.getAttribute('height'))
        expect(area(rects[0])).toBeGreaterThan(area(rects[1]))
        expect(screen.getByText('A')).toBeTruthy()
        expect(screen.getByText('B')).toBeTruthy()
    })
})
