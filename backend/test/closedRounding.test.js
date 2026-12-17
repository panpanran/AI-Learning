'use strict';

const { isRoundingLesson, buildClosedRoundingQuestion, fillClosedRoundingGaps, roundToPlace } = require('../lib/closedRounding');

describe('closed rounding questions', () => {
    it('rounds to one nearest ten or hundred', () => {
        expect(roundToPlace(732, 10)).toBe(730);
        expect(roundToPlace(615, 100)).toBe(600);
        const grid = buildClosedRoundingQuestion({
            kp: { id: 4361, name_en: 'Nearest on a Number Line' },
            place: 10,
            salt: 4,
            questionType: 'grid_in',
        });
        expect(grid.type).toBe('grid_in');
        expect(grid.content_en).toMatch(/Round \d+ to the nearest ten/);
        expect(grid.answer_en).toBe(String(roundToPlace(Number(grid.content_en.match(/\d+/)[0]), 10)));
        expect(grid.content_en).not.toMatch(/one such number/i);
    });

    it('fills only the missing slots for a rounding lesson', () => {
        const lesson = { id: 4363, name_cn: '凑到哪一位', description: 'Round numbers to the nearest ten or hundred.' };
        expect(isRoundingLesson(lesson)).toBe(true);
        expect(isRoundingLesson({ name_en: 'Area Hunt' })).toBe(false);
        const made = fillClosedRoundingGaps({ knowledgePoints: [lesson], gridGap: 1, mcqGap: 0 });
        expect(made).toHaveLength(1);
        expect(made[0].type).toBe('grid_in');
        expect(fillClosedRoundingGaps({ knowledgePoints: [{ name_en: 'Area Hunt' }], gridGap: 2, mcqGap: 3 })).toEqual([]);
    });
});
