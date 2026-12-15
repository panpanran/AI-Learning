'use strict';

const { buildPythonEvalArgs } = require('../lib/ragasAuditor');

describe('LangSmith RAGAS wiring', () => {
    it('asks the Python evaluator to trace and file low scores when a key is set', () => {
        const args = buildPythonEvalArgs('in.jsonl', 'out.json', { LANGSMITH_API_KEY: 'ls-test' });
        expect(args[0].endsWith('evaluate_ragas.py')).toBe(true);
        expect(args).toContain('--promote-low-scores');
        expect(args).toContain('--quiet');
    });

    it('leaves dataset promotion off without a key', () => {
        const args = buildPythonEvalArgs('in.jsonl', 'out.json', {});
        expect(args).not.toContain('--promote-low-scores');
    });
});
