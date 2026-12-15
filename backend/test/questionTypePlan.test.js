'use strict';

const {
    buildQuestionTypePlan,
    classifyQuestionShape,
    pickWithTypeQuota,
    orderByTypePlan,
} = require('../lib/questionTypePlan');

const mcq = (id, answer = '1') => ({
    id,
    type: 'mcq',
    options: { en: ['1', '2', '3', '4'], zh: ['1', '2', '3', '4'] },
    answer_en: answer,
    answer_cn: answer,
});
const grid = (id, answer = '30') => ({ id, type: 'grid_in', options: null, answer_en: answer, answer_cn: answer });

describe('classifyQuestionShape', () => {
    it('uses the item shape, not its label', () => {
        expect(classifyQuestionShape({ ...mcq(1), type: 'grid_in' })).toBe('mcq');
        expect(classifyQuestionShape({ ...grid(1), type: 'mcq' })).toBe('grid_in');
        expect(classifyQuestionShape({ ...grid(1), options: { en: [], zh: [] } })).toBe('grid_in');
    });

    it('rejects optionless items without a numeric answer', () => {
        expect(classifyQuestionShape(grid(1, '90 degrees'))).toBe(null);
        expect(classifyQuestionShape(grid(1, 'Four equal sides'))).toBe(null);
    });

    it('never turns a numeric-answer MCQ with unparseable choices into a fill-in', () => {
        expect(classifyQuestionShape({ ...mcq(1), options: { A: { en: '1' } } })).toBe(null);
        expect(classifyQuestionShape({ ...mcq(1), options: ['1', '2'] })).toBe(null);
    });
});

describe('pickWithTypeQuota', () => {
    it('takes at most one grid_in for a Math 5-pack even when the pool has several', () => {
        const pool = [mcq(1), grid(2), grid(3), mcq(4), grid(5), mcq(6), mcq(7)];
        const picked = pickWithTypeQuota(pool, 5, 1);
        expect(picked.map(q => q.id)).toEqual([1, 2, 4, 6, 7]);
    });

    it('stays short (so GPT fills grid_in) when the bank has no grid_in', () => {
        const picked = pickWithTypeQuota([mcq(1), mcq(2), mcq(3), mcq(4), mcq(5)], 5, 1);
        expect(picked).toHaveLength(4);
    });
});

describe('orderByTypePlan', () => {
    it('moves the grid_in to the planned last slot and keeps MCQ options', () => {
        const plan = buildQuestionTypePlan(5, 'math');
        const out = orderByTypePlan([mcq(1), grid(2), mcq(3), mcq(4), grid(5)], plan);
        expect(out.map(q => q.type)).toEqual(['mcq', 'mcq', 'mcq', 'grid_in', 'grid_in']);
        expect(out.slice(0, 3).every(q => q.options && q.options.en.length === 4)).toBe(true);
    });

    it('keeps every item when types do not match the plan', () => {
        const plan = buildQuestionTypePlan(5, 'math');
        const out = orderByTypePlan([mcq(1), mcq(2), mcq(3), mcq(4), mcq(5)], plan);
        expect(out).toHaveLength(5);
    });
});
