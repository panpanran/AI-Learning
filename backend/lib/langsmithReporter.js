'use strict';

/**
 * Send a finished RAGAS audit to LangSmith as one run plus numeric feedback.
 * No-op unless LANGSMITH_API_KEY is set. Never throws to the caller.
 */

function isLangSmithEnabled(env = process.env) {
    return Boolean(String(env.LANGSMITH_API_KEY || '').trim());
}

function dottedOrder(start, runId) {
    const stamp = start.toISOString().replace(/[-:]/g, '').replace('.', '');
    return `${stamp}${runId}`;
}

function numericScores(record) {
    const scores = record && record.scores && typeof record.scores === 'object' ? record.scores : {};
    const out = [];
    for (const [key, value] of Object.entries(scores)) {
        const score = Number(value);
        if (!Number.isFinite(score)) continue;
        out.push({ key, score });
    }
    return out;
}

function batchScores(batch) {
    const out = [];
    if (!batch || typeof batch !== 'object') return out;
    for (const [key, value] of Object.entries(batch)) {
        const score = Number(value);
        if (!Number.isFinite(score)) continue;
        out.push({ key, score });
    }
    return out;
}

async function publishRagasAuditToLangSmith(auditEntry, options = {}) {
    const env = options.env || process.env;
    if (!isLangSmithEnabled(env) || !auditEntry) return { sent: false, reason: 'disabled' };

    const fetchImpl = options.fetchImpl || fetch;
    const endpoint = String(env.LANGSMITH_ENDPOINT || 'https://api.smith.langchain.com').replace(/\/$/, '');
    const apiKey = String(env.LANGSMITH_API_KEY).trim();
    const project = String(env.LANGSMITH_PROJECT || 'maxailearning');
    const runId = String(auditEntry.batch_id || '');
    if (!runId) return { sent: false, reason: 'missing_batch_id' };

    const start = auditEntry.at ? new Date(auditEntry.at) : new Date();
    const end = new Date(start.getTime() + 1);
    const headers = {
        'content-type': 'application/json',
        'x-api-key': apiKey,
    };

    const runRes = await fetchImpl(`${endpoint}/runs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            id: runId,
            trace_id: runId,
            name: 'diagnostic-ragas',
            run_type: 'chain',
            start_time: start.toISOString(),
            end_time: end.toISOString(),
            dotted_order: dottedOrder(start, runId),
            session_name: project,
            inputs: {
                question_count: auditEntry.question_count || 0,
                lang: auditEntry.lang || 'en',
            },
            outputs: {
                status: auditEntry.status || '',
                batch: auditEntry.batch || {},
            },
            extra: {
                metadata: {
                    source: 'ragas',
                    batch_id: runId,
                },
            },
        }),
    });
    if (!runRes.ok) {
        const detail = await runRes.text().catch(() => '');
        throw new Error(`LangSmith run failed (${runRes.status}) ${detail.slice(0, 300)}`);
    }

    const feedback = [
        ...batchScores(auditEntry.batch).map((item) => ({ ...item, key: `batch.${item.key}` })),
    ];
    const rows = Array.isArray(auditEntry.rows) ? auditEntry.rows : [];
    rows.forEach((row, index) => {
        for (const item of numericScores(row)) {
            feedback.push({ key: `q${index + 1}.${item.key}`, score: item.score });
        }
    });

    for (const item of feedback) {
        const feedbackRes = await fetchImpl(`${endpoint}/feedback`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                run_id: runId,
                key: item.key,
                score: item.score,
                feedback_source: { type: 'api' },
            }),
        });
        if (!feedbackRes.ok) {
            const detail = await feedbackRes.text().catch(() => '');
            throw new Error(`LangSmith feedback failed (${feedbackRes.status}) ${detail.slice(0, 300)}`);
        }
    }

    return { sent: true, runId, feedback: feedback.length };
}

function queueLangSmithFromAudit(auditEntry) {
    if (!isLangSmithEnabled() || !auditEntry) return;
    setImmediate(() => {
        publishRagasAuditToLangSmith(auditEntry).catch((err) => {
            console.error('[langsmith] ragas publish failed:', err && err.message ? err.message : err);
        });
    });
}

module.exports = {
    isLangSmithEnabled,
    publishRagasAuditToLangSmith,
    queueLangSmithFromAudit,
    numericScores,
    batchScores,
};
