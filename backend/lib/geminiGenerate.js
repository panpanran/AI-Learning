'use strict';

/** Gemini 3 Flash output ceiling. Question generation uses this instead of a 5000 cap. */
const QUESTION_MAX_OUTPUT_TOKENS = 65536;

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

function repairLooseJson(text) {
    const s = String(text || '');
    let out = '';
    let inString = false;
    let escape = false;
    let expectKey = false;
    const stack = [];
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inString) {
            out += ch;
            if (escape) {
                escape = false;
                continue;
            }
            if (ch === '\\') {
                escape = true;
                continue;
            }
            if (ch === '"') {
                inString = false;
                if (expectKey) {
                    let j = i + 1;
                    while (j < s.length && /\s/.test(s[j])) j++;
                    const next = s[j];
                    if (next && next !== ':' && next !== ',' && next !== '}' && next !== ']') out += ':';
                    expectKey = false;
                }
            }
            continue;
        }
        if (ch === '"') {
            inString = true;
            out += ch;
            continue;
        }
        if (ch === '{' || ch === '[') {
            stack.push(ch);
            expectKey = ch === '{';
            out += ch;
            continue;
        }
        if (ch === '}' || ch === ']') {
            stack.pop();
            expectKey = false;
            out += ch;
            continue;
        }
        if (ch === ',') {
            let j = i + 1;
            while (j < s.length && /\s/.test(s[j])) j++;
            if (s[j] === '}' || s[j] === ']') continue;
            expectKey = stack[stack.length - 1] === '{';
            out += ch;
            continue;
        }
        if (ch === ':') expectKey = false;
        out += ch;
    }
    return out;
}

function parseLooseJsonObject(text) {
    const stripped = String(text || '').trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```\s*$/i, '')
        .trim();
    if (!stripped) return null;
    const body = stripped.startsWith('{') ? stripped : ((stripped.match(/\{[\s\S]*\}/) || [])[0] || stripped);
    try {
        const value = JSON.parse(body);
        if (value && typeof value === 'object') return { value, text: body, repaired: false };
    } catch { /* try the repaired form */ }
    const repaired = repairLooseJson(body);
    try {
        const value = JSON.parse(repaired);
        if (value && typeof value === 'object') return { value, text: repaired, repaired: true };
    } catch { /* still not JSON */ }
    return null;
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

function thinkingLevelForModel(model) {
    const id = String(model || '');
    // 3.8 Flash cannot use MINIMAL; LOW is its fastest setting. 3.6 can turn thinking nearly off.
    if (id === 'gemini-3.8-flash') return 'LOW';
    if (id.startsWith('gemini-3')) return 'MINIMAL';
    return null;
}

function toGeminiRequest(messages, temperature, maxOutputTokens, model) {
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
            maxOutputTokens: Math.max(1, Number(maxOutputTokens) || QUESTION_MAX_OUTPUT_TOKENS),
            responseMimeType: 'application/json',
        },
    };
    const thinkingLevel = thinkingLevelForModel(model);
    if (thinkingLevel) body.generationConfig.thinkingConfig = { thinkingLevel };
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
            const thinkingLevel = thinkingLevelForModel(model);
            console.log(
                '[gemini] request',
                model,
                'maxOutputTokens=' + Math.max(1, Number(maxOutputTokens) || QUESTION_MAX_OUTPUT_TOKENS),
                'thinking=' + (thinkingLevel || 'default')
            );
            const pending = Promise.resolve(fetchFn(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': key,
                    },
                    body: JSON.stringify(toGeminiRequest(messages, temperature, maxOutputTokens, model)),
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
            const loose = parseLooseJsonObject(text);
            if (loose) {
                if (loose.repaired) console.log('[gemini] repaired json', model);
                return { model, text: loose.text, ...summary };
            }
            if (text.trim()) {
                lastError = new Error(`Gemini ${model} returned unreadable JSON`);
                console.log('[gemini] unreadable json', model, 'finish=' + (summary.finishReason || 'none'));
                continue;
            }
            lastError = new Error(`Gemini ${model} returned no text`);
            console.log('[gemini] empty text', model, 'finish=' + (summary.finishReason || 'none'));
            continue;
        }
        const failure = new Error(`Gemini ${model} HTTP ${response.status}: ${raw.slice(0, 400)}`);
        failure.status = response.status;
        lastError = failure;
        if (response.status === 400 && /thinking/i.test(raw)) {
            console.log('[gemini] thinking level rejected', model);
            continue;
        }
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
            maxOutputTokens: QUESTION_MAX_OUTPUT_TOKENS,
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
    QUESTION_MAX_OUTPUT_TOKENS,
    GEMINI_MODEL_CHAIN,
    geminiApiKey,
    isFailoverResponse,
    generateJsonWithGemini,
    completeQuestionGeneration,
    parseLooseJsonObject,
};
