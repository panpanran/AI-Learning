const { runDiagnosticJudge } = require('../lib/diagnosticEvalJudge');

describe('diagnostic quality judge', () => {
    const previousGemini = process.env.GEMINI_API_KEY;
    const previousOpenAI = process.env.OPENAI_API_KEY;

    afterEach(() => {
        if (previousGemini === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousGemini;
        if (previousOpenAI === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = previousOpenAI;
        delete global.fetch;
    });

    it('scores a sample with Gemini and does not call OpenAI when GEMINI_API_KEY is set', async () => {
        process.env.GEMINI_API_KEY = 'test-gemini-key';
        process.env.OPENAI_API_KEY = 'sk-should-not-be-used';
        const calls = [];
        global.fetch = async (url, options) => {
            calls.push({ url: String(url), key: options.headers['x-goog-api-key'] });
            const body = JSON.stringify({
                kp_alignment: { score: 0.9, reason: 'matches the skill' },
                explanation_support: { pass: true, reason: 'supports the answer' },
                distractor_quality: { score: 0.8, reason: 'plausible' },
            });
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{ content: { parts: [{ text: body }] } }],
                }),
            };
        };

        const judged = await runDiagnosticJudge([{
            question: 'What is 1+1?',
            answer: '2',
            explanation: '1+1=2',
            options: ['1', '2', '3'],
        }]);

        expect(calls.length).toBe(1);
        expect(String(calls[0].url)).toContain('generativelanguage.googleapis.com');
        expect(calls[0].key).toBe('test-gemini-key');
        expect(judged.rows[0].scores.kp_alignment).toBe(0.9);
        expect(judged.rows[0].scores.explanation_support).toBe(true);
    });
});
