'use strict';

const {
    initialAskCount,
    continuationTypePlan,
    nextTopUpSpec,
    alreadyAcceptedNote,
} = require('../lib/questionTopUp');

describe('question top-up (FS-20261206-question-top-up)', () => {
    it('keeps the spare padding on the first ask', () => {
        expect(initialAskCount(5, 25)).toBe(15);
        expect(initialAskCount(5, 0)).toBe(10);
    });

    it('asks for the missing fill-in and does not add spares', () => {
        const spec = nextTopUpSpec({
            missing: 5,
            acceptedCount: 4,
            gridTarget: 1,
            gridHave: 0,
            attempt: 0,
        });
        expect(spec).toEqual({
            askN: 1,
            gridAsk: 1,
            types: ['grid_in'],
        });
        expect(continuationTypePlan(3, 1)).toEqual(['grid_in', 'mcq', 'mcq']);
    });

    it('does not plan another call when the set is full or the call is already exact', () => {
        expect(nextTopUpSpec({
            missing: 5,
            acceptedCount: 5,
            gridTarget: 1,
            gridHave: 1,
            attempt: 0,
        })).toBeNull();
        expect(nextTopUpSpec({
            missing: 1,
            acceptedCount: 0,
            gridTarget: 1,
            gridHave: 0,
            attempt: 0,
            exactAsk: true,
        })).toBeNull();
        expect(nextTopUpSpec({
            missing: 5,
            acceptedCount: 4,
            gridTarget: 1,
            gridHave: 0,
            attempt: 2,
        })).toBeNull();
    });

    it('names the questions already accepted', () => {
        const held = [
            { type: 'mcq', content_en: 'What is 2 + 2?', content_options_hash: 'h1', metadata: { nums: [2, 2] } },
            { type: 'mcq', content_en: 'What is 2 + 2?', content_options_hash: 'h1' },
        ];
        const zh = alreadyAcceptedNote(held, 'zh');
        const en = alreadyAcceptedNote(held, 'en');
        expect(zh).toContain('不要再写');
        expect(zh).toContain('What is 2 + 2?');
        expect(zh.match(/1\. \[mcq\]/g)).toHaveLength(1);
        expect(en).toContain('already accepted');
        expect(en).toContain('nums=2,2');
    });
});
