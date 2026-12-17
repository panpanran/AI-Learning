'use strict';

const { isMentalStrategyQuestion, isEstimateOrRoundingQuestion, dropMentalStrategyQuestions } = require('../lib/stemPolicy');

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

    it('keeps rounding to the nearest ten or hundred and still rejects a bare estimate', () => {
        expect(isEstimateOrRoundingQuestion({
            content_en: 'Estimate the sum of 498 and 305 by rounding each number to the nearest hundred.',
        })).toBe(false);
        expect(isMentalStrategyQuestion({
            content_en: 'Round 615 to the nearest hundred.',
        })).toBe(false);
        expect(isEstimateOrRoundingQuestion({
            content_cn: '把 498 和 305 四舍五入到百位再估算。',
        })).toBe(false);
        expect(isEstimateOrRoundingQuestion({
            content_en: 'Estimate 29 + 31.',
        })).toBe(true);
        expect(isEstimateOrRoundingQuestion({
            content_en: 'What is 498 + 305?',
            metadata: { context: 'estimation' },
        })).toBe(true);
        expect(isMentalStrategyQuestion({
            content_en: 'Which number is the greatest: 3,456; 3,465; 3,546; or 3,564?',
        })).toBe(false);
        expect(isMentalStrategyQuestion({
            content_en: 'A shape is rotated 180 degrees around a point. How many degrees did it turn?',
        })).toBe(false);
    });
});
