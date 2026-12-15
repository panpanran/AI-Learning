'use strict';

const { AMPLIFY_DESMOS_MATH_G3, UNITS } = require('../lib/curricula/amplifyDesmosMathG3');

describe('Amplify Desmos Math Grade 3 catalog', () => {
    it('has one knowledge point for each of the 120 lessons', () => {
        const lessons = AMPLIFY_DESMOS_MATH_G3.lessons;
        expect(lessons).toHaveLength(120);
        expect(new Set(lessons.map((lesson) => lesson.lesson_code)).size).toBe(120);
        expect(lessons.map((lesson) => lesson.sort_order)).toEqual(
            Array.from({ length: 120 }, (_, i) => i + 1)
        );
    });

    it('keeps the seven units in book order', () => {
        expect(UNITS.map((unit) => unit.lessons.length)).toEqual([18, 13, 22, 20, 17, 17, 13]);
        expect(AMPLIFY_DESMOS_MATH_G3.grade_code).toBe('G3');
        expect(AMPLIFY_DESMOS_MATH_G3.subject_code).toBe('math');
        expect(AMPLIFY_DESMOS_MATH_G3.lessons[0].name_en).toContain('Finding Equal Groups');
        expect(AMPLIFY_DESMOS_MATH_G3.lessons[119].name_en).toContain('Designing a Tiny House');
    });
});
