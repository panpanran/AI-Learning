/**
 * @vitest-environment jsdom
 */
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import App from '../App'
import API from '../api'
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'

vi.mock('../api', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
    },
}))

describe('textbook selection', () => {
    beforeEach(() => {
        localStorage.setItem('token', 'tok')
        localStorage.setItem('lang', 'zh')
        ;(API.get as any).mockImplementation((url: string, config?: any) => {
            if (url === '/api/meta/grades') {
                return Promise.resolve({ data: { grades: [{ id: 3, code: 'G3', name_zh: '小学3年级', name_en: 'Grade 3' }] } })
            }
            if (url === '/api/meta/grade-subjects') {
                return Promise.resolve({
                    data: {
                        items: [
                            { subject_id: 1, subject_code: 'math', name_zh: '数学', name_en: 'Math' },
                            { subject_id: 2, subject_code: 'english', name_zh: '英语', name_en: 'English' },
                        ],
                    },
                })
            }
            if (url === '/api/meta/knowledge-points') {
                const book = String(config?.params?.curriculum_id || '')
                const points = book === '9'
                    ? [
                        { id: 11, name_en: '1.01 Finding Equal Groups', name_cn: '1.01 找相等的组', unit_name_en: 'Unit 1', unit_name_cn: '单元1', sort_order: 1 },
                        { id: 12, name_en: '1.02 Equal Groups', name_cn: '1.02 相等的组', unit_name_en: 'Unit 1', unit_name_cn: '单元1', sort_order: 2 },
                    ]
                    : []
                return Promise.resolve({ data: { knowledge_points: points } })
            }
            if (url === '/api/meta/curricula') {
                const subjectId = String(config?.params?.subject_id || '')
                const curricula = subjectId === '1'
                    ? [{ id: 9, code: 'amplify-desmos-math-g3', name_zh: 'Amplify Desmos Math 三年级', name_en: 'Amplify Desmos Math Grade 3', lesson_count: 120 }]
                    : []
                return Promise.resolve({ data: { curricula } })
            }
            return Promise.resolve({ data: {} })
        })
        ;(API.post as any).mockResolvedValue({ data: {} })
    })

    afterEach(() => {
        localStorage.clear()
    })

    it('asks for a textbook only after math is selected', async () => {
        render(
            <MemoryRouter>
                <App />
            </MemoryRouter>
        )

        const grade = await screen.findByDisplayValue('Select Grade')
        fireEvent.change(grade, { target: { value: '3' } })

        const subject = await screen.findByDisplayValue('Select Subject')
        expect(screen.queryByText('Textbook')).toBeNull()

        fireEvent.change(subject, { target: { value: '2' } })
        expect(screen.queryByText('Textbook')).toBeNull()

        fireEvent.change(subject, { target: { value: '1' } })
        expect(await screen.findByText('Textbook')).toBeTruthy()
        expect(await screen.findByRole('option', { name: 'Amplify Desmos Math Grade 3 (120 lessons)' })).toBeTruthy()
        expect(screen.getByRole('option', { name: 'Grade topics' })).toBeTruthy()
        expect(screen.queryByText('Knowledge points')).toBeNull()

        const textbook = screen.getAllByRole('combobox')[2]
        fireEvent.change(textbook, { target: { value: '9' } })
        expect(await screen.findByText('1.01 Finding Equal Groups')).toBeTruthy()
        expect(screen.getByText('1.02 Equal Groups')).toBeTruthy()
        expect(screen.getByText('Unit 1')).toBeTruthy()
    })
})
