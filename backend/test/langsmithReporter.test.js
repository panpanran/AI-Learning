'use strict';

const { publishRagasAuditToLangSmith, isLangSmithEnabled } = require('../lib/langsmithReporter');

describe('LangSmith RAGAS publish', () => {
    it('stays quiet without an API key', async () => {
        const result = await publishRagasAuditToLangSmith(
            { batch_id: '11111111-1111-1111-1111-111111111111', batch: { mean_answer_relevancy: 0.8 } },
            { env: {} }
        );
        expect(result).toEqual({ sent: false, reason: 'disabled' });
        expect(isLangSmithEnabled({})).toBe(false);
    });

    it('posts the run and each numeric score', async () => {
        const calls = [];
        const fetchImpl = async (url, init) => {
            calls.push({ url, body: JSON.parse(init.body) });
            return { ok: true, status: 200, text: async () => '' };
        };
        const result = await publishRagasAuditToLangSmith({
            batch_id: '22222222-2222-2222-2222-222222222222',
            at: '2026-12-15T23:00:00.000Z',
            question_count: 5,
            lang: 'zh',
            status: 'ok',
            batch: { mean_answer_relevancy: 0.91, note: 'skip' },
            rows: [{ scores: { answer_relevancy: 0.8, kp_alignment: 1 } }],
        }, {
            env: { LANGSMITH_API_KEY: 'test-key', LANGSMITH_PROJECT: 'maxai-test' },
            fetchImpl,
        });

        expect(result.sent).toBe(true);
        expect(result.feedback).toBe(3);
        expect(calls[0].url).toBe('https://api.smith.langchain.com/runs');
        expect(calls[0].body.name).toBe('diagnostic-ragas');
        expect(calls[0].body.session_name).toBe('maxai-test');
        expect(calls[0].body.trace_id).toBe('22222222-2222-2222-2222-222222222222');
        expect(calls.slice(1).map((call) => call.body.key)).toEqual([
            'batch.mean_answer_relevancy',
            'q1.answer_relevancy',
            'q1.kp_alignment',
        ]);
    });
});
