'use strict';

const { isLessonSettled, pickFrontierLesson, planCurriculumLessonIds, planRandomKnowledgePointIds } = require('../lib/curriculumPlan');

function lesson(id, sort) {
    return { id, sort_order: sort, name_en: `L${sort}` };
}

describe('curriculum lesson plan', () => {
    const lessons = [lesson(10, 1), lesson(11, 2), lesson(12, 3)];

    it('treats two correct attempts as settled and a miss as not', () => {
        expect(isLessonSettled({ total: 2, correct: 2 })).toBe(true);
        expect(isLessonSettled({ total: 5, correct: 4 })).toBe(true);
        expect(isLessonSettled({ total: 5, correct: 3 })).toBe(false);
        expect(isLessonSettled({ total: 1, correct: 1 })).toBe(false);
        expect(isLessonSettled(null)).toBe(false);
    });

    it('starts at the first lesson when there is no history', () => {
        const picked = pickFrontierLesson(lessons, new Map());
        expect(picked.id).toBe(10);
        expect(planCurriculumLessonIds(lessons, new Map(), 5)).toEqual([10, 10, 10, 10, 10]);
    });

    it('stays on a lesson until it is settled', () => {
        const stats = new Map([[10, { total: 5, correct: 2 }]]);
        expect(pickFrontierLesson(lessons, stats).id).toBe(10);
    });

    it('moves to the next lesson after the earlier one is settled', () => {
        const stats = new Map([
            [10, { total: 5, correct: 5 }],
            [11, { total: 1, correct: 1 }],
        ]);
        expect(pickFrontierLesson(lessons, stats).id).toBe(11);
    });

    it('draws every question from the selected knowledge points, using each before repeating', () => {
        const plan = planRandomKnowledgePointIds([4, 4, 9, 2], 5);
        expect(plan).toHaveLength(5);
        expect(plan.every((id) => [2, 4, 9].includes(id))).toBe(true);
        expect(new Set(plan.slice(0, 3)).size).toBe(3);
        expect(planRandomKnowledgePointIds([], 5)).toEqual([]);
    });

    it('reviews the weakest lesson after the whole book is settled', () => {
        const stats = new Map([
            [10, { total: 4, correct: 4 }],
            [11, { total: 5, correct: 4 }],
            [12, { total: 10, correct: 8 }],
        ]);
        expect(pickFrontierLesson(lessons, stats).id).toBe(11);
    });
});
