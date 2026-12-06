'use strict';

/** Free-tier quality order: best Flash first, then smaller Flash-Lite models. */
const GEMINI_MODEL_CHAIN = [
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3-flash-preview',
];

function geminiApiKey() {
    return String(process.env.GEMINI_API_KEY || '').trim();
}

function geminiModelTimeoutMs(override) {
    const chosen = override == null ? process.env.GEMINI_MODEL_TIMEOUT_MS : override;
    const parsed = Number(chosen);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    return 60000;
}

function isAbortError(err) {
    const name = err && err.name ? String(err.name) : '';
    if (name === 'AbortError' || name === 'TimeoutError') return true;
    const message = err && err.message ? String(err.message).toLowerCase() : '';
    return message.includes('aborted') || message.includes('timed out');
}

function isFailoverResponse(status, bodyText) {
    if (status === 429 || status === 404 || status === 503) return true;
    const text = String(bodyText || '').toLowerCase();
    return text.includes('resource_exhausted')
        || text.includes('quota')
        || text.includes('rate limit')
        || text.includes('rate_limit')
        || text.includes('unavailable');
}

function textFromGeminiBody(body) {
    const parts = geminiParts(body);
    return parts.map((part) => (part && part.text) ? String(part.text) : '').join('');
}

function geminiParts(body) {
    const parts = body && body.candidates && body.candidates[0] && body.candidates[0].content
        ? body.candidates[0].content.parts
        : null;
    return Array.isArray(parts) ? parts : [];
}

function summarizeGeminiCandidate(body) {
    const candidate = body && body.candidates && body.candidates[0] ? body.candidates[0] : null;
    const parts = geminiParts(body);
    const usage = body && body.usageMetadata ? body.usageMetadata : {};
    return {
        finishReason: candidate && candidate.finishReason ? String(candidate.finishReason) : null,
        partCount: parts.length,
        thoughtParts: parts.filter((part) => part && part.thought).length,
        promptTokens: Number(usage.promptTokenCount) || 0,
        outputTokens: Number(usage.candidatesTokenCount) || 0,
        thoughtTokens: Number(usage.thoughtsTokenCount) || 0,
    };
}

function logGeminiResponse(model, text, summary) {
    const info = summary || {};
    console.log(
        '[gemini] response',
        model,
        'finish=' + (info.finishReason || 'none'),
        'chars=' + String(text || '').length,
        'parts=' + info.partCount,
        'thoughtParts=' + info.thoughtParts,
        'promptTokens=' + info.promptTokens,
        'outputTokens=' + info.outputTokens,
        'thoughtTokens=' + info.thoughtTokens
    );
}

function toGeminiRequest(messages, temperature, maxOutputTokens) {
    const list = Array.isArray(messages) ? messages : [];
    const system = list
        .filter((message) => message && message.role === 'system')
        .map((message) => String(message.content || ''))
        .filter(Boolean)
        .join('\n\n');
    const contents = list
        .filter((message) => message && message.role !== 'system')
        .map((message) => ({
            role: message.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(message.content || '') }],
        }));
    const body = {
        contents: contents.length ? contents : [{ role: 'user', parts: [{ text: system || 'Generate questions.' }] }],
        generationConfig: {
            temperature: Number.isFinite(Number(temperature)) ? Number(temperature) : 0.55,
            maxOutputTokens: Math.max(1, Number(maxOutputTokens) || 5000),
            responseMimeType: 'application/json',
        },
    };
    if (system && contents.length) {
        body.systemInstruction = { parts: [{ text: system }] };
    }
    return body;
}

async function generateJsonWithGemini({
    apiKey,
    messages,
    temperature,
    maxOutputTokens,
    onModel,
    fetchImpl,
    models,
    timeoutMs,
} = {}) {
    const key = String(apiKey || geminiApiKey() || '').trim();
    if (!key) {
        const error = new Error('GEMINI_API_KEY is not set');
        error.code = 'gemini_not_configured';
        throw error;
    }
    const chain = Array.isArray(models) && models.length ? models : GEMINI_MODEL_CHAIN;
    const fetchFn = fetchImpl || fetch;
    const waitMs = geminiModelTimeoutMs(timeoutMs);
    let lastError = null;
    for (const model of chain) {
        if (typeof onModel === 'function') await onModel(model);
        const controller = new AbortController();
        let timer = null;
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => {
                try { controller.abort(); } catch { /* the race below still moves on */ }
                const err = new Error(`Gemini ${model} timed out after ${waitMs}ms`);
                err.name = 'TimeoutError';
                reject(err);
            }, waitMs);
            if (timer && typeof timer.unref === 'function') timer.unref();
        });
        let response;
        try {
            console.log('[gemini] request', model, 'maxOutputTokens=' + Math.max(1, Number(maxOutputTokens) || 5000));
            const pending = Promise.resolve(fetchFn(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': key,
                    },
                    body: JSON.stringify(toGeminiRequest(messages, temperature, maxOutputTokens)),
                    signal: controller.signal,
                }
            )).catch((err) => {
                if (isAbortError(err)) return null;
                throw err;
            });
            pending.catch(() => {});
            // Promise.race still ends when the model stays silent and fetch ignores abort.
            response = await Promise.race([pending, deadline]);
            if (!response) {
                lastError = new Error(`Gemini ${model} timed out after ${waitMs}ms`);
                console.log('[gemini] timeout', model);
                continue;
            }
        } catch (err) {
            if (isAbortError(err)) {
                lastError = new Error(`Gemini ${model} timed out after ${waitMs}ms`);
                console.log('[gemini] timeout', model);
                continue;
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
        const raw = await response.text();
        let parsed = null;
        try {
            parsed = raw ? JSON.parse(raw) : null;
        } catch {
            parsed = null;
        }
        if (response.ok) {
            const text = textFromGeminiBody(parsed);
            const summary = summarizeGeminiCandidate(parsed);
            logGeminiResponse(model, text, summary);
            if (text.trim()) return { model, text, ...summary };
            lastError = new Error(`Gemini ${model} returned no text`);
            console.log('[gemini] empty text', model, 'finish=' + (summary.finishReason || 'none'));
            continue;
        }
        const failure = new Error(`Gemini ${model} HTTP ${response.status}: ${raw.slice(0, 400)}`);
        failure.status = response.status;
        lastError = failure;
        if (isFailoverResponse(response.status, raw)) continue;
        throw failure;
    }
    throw lastError || new Error('Gemini model chain exhausted');
}

/**
 * Question generation. Uses the Gemini chain when GEMINI_API_KEY is set.
 * Otherwise keeps the existing OpenAI chat completion.
 */
async function completeQuestionGeneration({
    aiClient,
    createChatCompletionJson,
    params,
    onModel,
    fetchImpl,
}) {
    if (geminiApiKey()) {
        const result = await generateJsonWithGemini({
            messages: params && params.messages,
            temperature: params && params.temperature,
            maxOutputTokens: params && params.max_tokens,
            onModel,
            fetchImpl,
        });
        return {
            choices: [{ message: { content: result.text } }],
            model: result.model,
            gemini: {
                finishReason: result.finishReason,
                partCount: result.partCount,
                thoughtParts: result.thoughtParts,
                promptTokens: result.promptTokens,
                outputTokens: result.outputTokens,
                thoughtTokens: result.thoughtTokens,
            },
        };
    }
    const model = params && params.model;
    if (typeof onModel === 'function') await onModel(model);
    return createChatCompletionJson(aiClient, params);
}

module.exports = {
    GEMINI_MODEL_CHAIN,
    geminiApiKey,
    isFailoverResponse,
    generateJsonWithGemini,
    completeQuestionGeneration,
};
