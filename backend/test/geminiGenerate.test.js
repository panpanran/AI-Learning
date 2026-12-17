const {
    QUESTION_MAX_OUTPUT_TOKENS,
    GEMINI_MODEL_CHAIN,
    generateJsonWithGemini,
    completeQuestionGeneration,
    isFailoverResponse,
    parseLooseJsonObject,
} = require('../lib/geminiGenerate');
const { createGenerationProgress, updateGenerationProgress } = require('../lib/generationProgress');

describe('Gemini question generation fallback', () => {
    it('moves to the next model when the better model is out of quota', async () => {
        const seen = [];
        const calls = [];
        const fetchImpl = async (url) => {
            calls.push(String(url));
            if (calls.length === 1) {
                return {
                    ok: false,
                    status: 429,
                    text: async () => JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }),
                };
            }
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{ content: { parts: [{ text: '{"questions":[]}' }] } }],
                }),
            };
        };

        const result = await generateJsonWithGemini({
            apiKey: 'test-key',
            messages: [{ role: 'user', content: 'make questions' }],
            temperature: 0.2,
            maxOutputTokens: 100,
            onModel: (model) => seen.push(model),
            fetchImpl,
            models: GEMINI_MODEL_CHAIN.slice(0, 2),
        });

        expect(GEMINI_MODEL_CHAIN.slice(0, 2)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
        expect(GEMINI_MODEL_CHAIN).not.toContain('gemini-3.8-flash');
        expect(GEMINI_MODEL_CHAIN).not.toContain('gemini-3.6-flash');
        expect(seen).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
        expect(result.model).toBe('gemini-3.1-flash-lite');
        expect(result.text).toContain('questions');
        expect(calls[0]).toContain('gemini-3.5-flash-lite');
        expect(calls[1]).toContain('gemini-3.1-flash-lite');
    });

    it('switches to the next model when the first one does not answer in time', async () => {
        const seen = [];
        const fetchImpl = (url, options) => {
            if (String(url).includes('gemini-3.5-flash-lite')) {
                return new Promise((resolve, reject) => {
                    const timer = setTimeout(() => resolve({
                        ok: true,
                        status: 200,
                        text: async () => '{"questions":[]}',
                    }), 5000);
                    options.signal.addEventListener('abort', () => {
                        clearTimeout(timer);
                        const err = new Error('The operation was aborted');
                        err.name = 'AbortError';
                        reject(err);
                    });
                });
            }
            return Promise.resolve({
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{ content: { parts: [{ text: '{"questions":[]}' }] } }],
                }),
            });
        };

        const result = await generateJsonWithGemini({
            apiKey: 'test-key',
            messages: [{ role: 'user', content: 'make questions' }],
            onModel: (model) => seen.push(model),
            fetchImpl,
            models: GEMINI_MODEL_CHAIN.slice(0, 2),
            timeoutMs: 40,
        });

        expect(seen).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
        expect(result.model).toBe('gemini-3.1-flash-lite');
    });

    it('switches to the next model when fetch never settles and ignores abort', async () => {
        const seen = [];
        const fetchImpl = (url) => {
            if (String(url).includes('gemini-3.5-flash-lite')) return new Promise(() => {});
            return Promise.resolve({
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{ content: { parts: [{ text: '{"questions":[]}' }] } }],
                }),
            });
        };

        const result = await generateJsonWithGemini({
            apiKey: 'test-key',
            messages: [{ role: 'user', content: 'make questions' }],
            onModel: (model) => seen.push(model),
            fetchImpl,
            models: GEMINI_MODEL_CHAIN.slice(0, 2),
            timeoutMs: 30,
        });

        expect(seen).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
        expect(result.model).toBe('gemini-3.1-flash-lite');
    });

    it('records why the model stopped and whether a part was only reasoning', async () => {
        const fetchImpl = async () => ({
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
                candidates: [{
                    finishReason: 'MAX_TOKENS',
                    content: {
                        parts: [
                            { thought: true, text: 'thinking' },
                            { text: '{"questions":[]}' },
                        ],
                    },
                }],
                usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20, thoughtsTokenCount: 5 },
            }),
        });

        const result = await generateJsonWithGemini({
            apiKey: 'test-key',
            messages: [{ role: 'user', content: 'make questions' }],
            maxOutputTokens: 5000,
            fetchImpl,
            models: ['gemini-3.5-flash-lite'],
        });

        expect(result.finishReason).toBe('MAX_TOKENS');
        expect(result.partCount).toBe(2);
        expect(result.thoughtParts).toBe(1);
        expect(result.thoughtTokens).toBe(5);
        expect(result.outputTokens).toBe(20);
    });

    it('repairs a missing colon and keeps that model reply', async () => {
        const broken = '{ "id": 1, "type" "mcq", "content_en": "467 + 258" }';
        let calls = 0;
        const fetchImpl = async () => {
            calls += 1;
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{
                        finishReason: 'STOP',
                        content: { parts: [{ text: broken }] },
                    }],
                }),
            };
        };

        const result = await generateJsonWithGemini({
            apiKey: 'test-key',
            messages: [{ role: 'user', content: 'make questions' }],
            fetchImpl,
            models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
        });

        expect(calls).toBe(1);
        expect(result.model).toBe('gemini-3.5-flash-lite');
        expect(parseLooseJsonObject(result.text).value.type).toBe('mcq');
    });

    it('tries the next model when the reply is not JSON', async () => {
        const seen = [];
        const fetchImpl = async (url) => {
            if (String(url).includes('gemini-3.5-flash-lite')) {
                return {
                    ok: true,
                    status: 200,
                    text: async () => JSON.stringify({
                        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }],
                    }),
                };
            }
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"questions":[]}' }] } }],
                }),
            };
        };

        const result = await generateJsonWithGemini({
            apiKey: 'test-key',
            messages: [{ role: 'user', content: 'make questions' }],
            onModel: (model) => seen.push(model),
            fetchImpl,
            models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
        });

        expect(seen).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
        expect(result.model).toBe('gemini-3.1-flash-lite');
    });

    it('uses the fastest thinking level each Flash model allows', async () => {
        const levels = [];
        const fetchImpl = async (url, options) => {
            const body = JSON.parse(options.body);
            levels.push(body.generationConfig.thinkingConfig.thinkingLevel);
            if (String(url).includes('gemini-3.8-flash')) {
                return { ok: false, status: 429, text: async () => 'RESOURCE_EXHAUSTED' };
            }
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{ content: { parts: [{ text: '{"questions":[]}' }] } }],
                }),
            };
        };

        await generateJsonWithGemini({
            apiKey: 'test-key',
            messages: [{ role: 'user', content: 'make questions' }],
            fetchImpl,
            models: ['gemini-3.8-flash', 'gemini-3.6-flash'],
        });

        expect(levels).toEqual(['LOW', 'MINIMAL']);
    });

    it('stops on an invalid key instead of trying a weaker model', async () => {
        let calls = 0;
        const fetchImpl = async () => {
            calls += 1;
            return { ok: false, status: 401, text: async () => 'API key not valid' };
        };

        await expect(generateJsonWithGemini({
            apiKey: 'bad',
            messages: [
                { role: 'system', content: 'sys' },
                { role: 'user', content: 'user' },
            ],
            onModel: () => {},
            fetchImpl,
            models: GEMINI_MODEL_CHAIN,
        })).rejects.toThrow(/HTTP 401/);
        expect(calls).toBe(1);
    });

    it('treats missing models and temporary outages as failover, and a bad request as final', () => {
        expect(isFailoverResponse(404, '')).toBe(true);
        expect(isFailoverResponse(503, '')).toBe(true);
        expect(isFailoverResponse(400, 'bad request')).toBe(false);
    });

    it('keeps the OpenAI completion when no Gemini key is set', async () => {
        const previous = process.env.GEMINI_API_KEY;
        delete process.env.GEMINI_API_KEY;
        const seen = [];
        const completion = await completeQuestionGeneration({
            aiClient: { mocked: true },
            createChatCompletionJson: async (_client, params) => ({
                choices: [{ message: { content: '{"ok":true}' } }],
                model: params.model,
            }),
            params: {
                model: 'gpt-4.1-mini',
                messages: [{ role: 'user', content: 'hi' }],
            },
            onModel: (model) => seen.push(model),
        });
        if (previous === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previous;
        expect(seen).toEqual(['gpt-4.1-mini']);
        expect(completion.choices[0].message.content).toContain('ok');
    });

    it('publishes the active model on the generation progress job', () => {
        const job = createGenerationProgress({ userId: 7, kind: 'diagnostic' });
        const generating = updateGenerationProgress(job.id, 7, {
            stage: 'generating',
            percent: 42,
            message: 'AI is generating questions',
            model: 'gemini-3.8-flash',
        });
        expect(generating.model).toBe('gemini-3.8-flash');
        const validating = updateGenerationProgress(job.id, 7, {
            stage: 'validating',
            percent: 62,
            message: 'Validating generated questions',
        });
        expect(validating.model).toBe('gemini-3.8-flash');
    });

    it('lets a question reply use the model output ceiling instead of 5000', async () => {
        const previous = process.env.GEMINI_API_KEY;
        process.env.GEMINI_API_KEY = 'test-key';
        let maxOutputTokens = null;
        const fetchImpl = async (_url, options) => {
            maxOutputTokens = JSON.parse(options.body).generationConfig.maxOutputTokens;
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"questions":[]}' }] } }],
                }),
            };
        };
        try {
            await completeQuestionGeneration({
                params: {
                    messages: [{ role: 'user', content: 'make questions' }],
                    max_tokens: 5000,
                },
                fetchImpl,
            });
        } finally {
            if (previous === undefined) delete process.env.GEMINI_API_KEY;
            else process.env.GEMINI_API_KEY = previous;
        }
        expect(maxOutputTokens).toBe(QUESTION_MAX_OUTPUT_TOKENS);
        expect(QUESTION_MAX_OUTPUT_TOKENS).toBe(65536);
    });
});
