'use strict';

const { gridInAnswersEqual, normalizeGridInAnswer } = require('../lib/gridInAnswer');
const { buildQuestionTypePlan, subjectSupportsGridIn } = require('../lib/questionTypePlan');

describe('gridInAnswersEqual', () => {
    it('matches int / decimal / fraction / negative', () => {
        expect(gridInAnswersEqual('2', '2')).toBe(true);
        expect(gridInAnswersEqual('2', '2.0')).toBe(true);
        expect(gridInAnswersEqual('1/2', '0.5')).toBe(true);
        expect(gridInAnswersEqual('2/4', '1/2')).toBe(true);
        expect(gridInAnswersEqual('-3', '-3.0')).toBe(true);
        expect(gridInAnswersEqual('1,000', '1000')).toBe(true);
        expect(gridInAnswersEqual('1/2', '1/3')).toBe(false);
        expect(gridInAnswersEqual('3 apples', '3')).toBe(false);
    });

    it('normalizeGridInAnswer reduces fractions', () => {
        expect(normalizeGridInAnswer('2/4')).toBe('1/2');
        expect(normalizeGridInAnswer('-6')).toBe('-6');
    });
});

describe('buildQuestionTypePlan', () => {
    it('math N=5 → 3 mcq + 2 grid_in', () => {
        expect(subjectSupportsGridIn('math')).toBe(true);
        expect(buildQuestionTypePlan(5, 'math')).toEqual(['mcq', 'mcq', 'mcq', 'grid_in', 'grid_in']);
        expect(buildQuestionTypePlan(10, 'math').filter((t) => t === 'grid_in')).toHaveLength(4);
    });

    it('non-math → all mcq', () => {
        expect(buildQuestionTypePlan(5, 'chinese')).toEqual(['mcq', 'mcq', 'mcq', 'mcq', 'mcq']);
    });
});
