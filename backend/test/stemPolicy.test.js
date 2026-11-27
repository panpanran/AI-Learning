'use strict';

const { isMentalStrategyQuestion, dropMentalStrategyQuestions } = require('../lib/stemPolicy');

describe('mental strategy stems', () => {
    it('rejects a strategy question and keeps an exact sum', () => {
        expect(isMentalStrategyQuestion({
            content_en: 'What is the mental strategy to add 29 + 31 quickly?',
        })).toBe(true);
        expect(isMentalStrategyQuestion({
            content_en: 'What is 29 + 31?',
        })).toBe(false);
        const kept = dropMentalStrategyQuestions([
            { content_en: 'What is the mental strategy to add 29 + 31 quickly?' },
            { content_cn: '29+31等于多少？' },
        ]);
        expect(kept).toHaveLength(1);
        expect(kept[0].content_cn).toMatch(/29\+31/);
    });
});
