'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsPath = require('path');
const { spawn } = require('child_process');
const { buildDiagnosticEvalSamples } = require('./ragasSamples');
const { isDiagnosticRulesEnabled, runDiagnosticRules } = require('./diagnosticEvalRules');
const { isDiagnosticJudgeEnabled, runDiagnosticJudge } = require('./diagnosticEvalJudge');
const { isFeedbackStoreEnabled, persistDiagnosticFeedback } = require('./feedbackStore');
const { isAgentsServiceEnabled, runAgentsQualityAudit } = require('./agentClient');

const RAGAS_DIR = fsPath.resolve(__dirname, '..', '..', 'ragas');
const INBOX_DIR = fsPath.join(RAGAS_DIR, 'inbox');
const AUDIT_LOG = fsPath.join(RAGAS_DIR, 'audit_log.jsonl');
const EVALUATE_SCRIPT = fsPath.join(RAGAS_DIR, 'evaluate_ragas.py');
const LANGSMITH_LOOP_SCRIPT = fsPath.join(RAGAS_DIR, 'langsmith_loop.py');
const PYTHON_SCORE_FIELDS = ['faithfulness', 'context_recall', 'answer_relevancy'];

let auditChain = Promise.resolve();

function auditLogMeta(meta) {
    const source = meta && typeof meta === 'object' ? meta : {};
    const recorded = {};
    for (const key of Object.keys(source)) {
        if (key === 'pool') continue;
        recorded[key] = source[key];
    }
    return recorded;
}

function isRagasAuditEnabled() {
    if (String(process.env.RAGAS_AUDIT || '1').trim() === '0') return false;
    return Boolean(String(process.env.OPENAI_API_KEY || '').trim());
}

function isDiagnosticAuditEnabled() {
    return isDiagnosticRulesEnabled() || isRagasAuditEnabled() || isDiagnosticJudgeEnabled();
}

function resolvePythonExecutable() {
    if (process.env.RAGAS_PYTHON) return process.env.RAGAS_PYTHON;

    const candidates = [
        fsPath.join(RAGAS_DIR, '..', '.venv', 'Scripts', 'python.exe'),
        fsPath.join(RAGAS_DIR, '..', '.venv', 'bin', 'python'),
        fsPath.join(RAGAS_DIR, '.venv', 'Scripts', 'python.exe'),
        fsPath.join(RAGAS_DIR, '.venv', 'bin', 'python'),
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
    }
    return 'python';
}

function runProcess(cmd, args, env) {
    return new Promise((resolve, reject) => {
        const child = spawn(cmd, args, {
            env: { ...process.env, ...env },
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
        child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
        child.on('error', reject);
        child.on('close', (code) => {
            if (code === 0) {
                resolve({ stdout, stderr });
            } else {
                const err = new Error(`Ragas process exited with code ${code}`);
                err.stdout = stdout;
                err.stderr = stderr;
                reject(err);
            }
        });
    });
}

function langsmithKeySet(env = process.env) {
    return Boolean(String(env.LANGSMITH_API_KEY || env.LANGCHAIN_API_KEY || '').trim());
}

function buildPythonEvalArgs(inputPath, outputPath, env = process.env) {
    const args = [EVALUATE_SCRIPT, '--input', inputPath, '--output', outputPath, '--quiet'];
    if (langsmithKeySet(env)) args.push('--promote-low-scores');
    return args;
}

async function runPythonRagas(samples, batchId) {
    if (!isRagasAuditEnabled() || !samples.length) return { result: null, error: null };

    fs.mkdirSync(INBOX_DIR, { recursive: true });

    const inputPath = fsPath.join(INBOX_DIR, `${batchId}.jsonl`);
    const outputPath = fsPath.join(INBOX_DIR, `${batchId}.result.json`);

    const legacyRows = samples.map((row) => ({
        question: row.question,
        answer: row.answer,
        contexts: row.contexts,
        ground_truth: row.ground_truth,
    }));

    fs.writeFileSync(
        inputPath,
        legacyRows.map((row) => JSON.stringify(row)).join('\n') + '\n',
        'utf8'
    );

    const python = resolvePythonExecutable();
    const envLocal = fsPath.resolve(__dirname, '..', '..', '..', '.env.local');

    try {
        await runProcess(python, buildPythonEvalArgs(inputPath, outputPath), {
            PYTHONIOENCODING: 'utf-8',
            DOTENV_PATH: envLocal,
        });

        let result = null;
        if (fs.existsSync(outputPath)) {
            result = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
        }
        return { result, error: null };
    } catch (err) {
        return { result: null, error: err };
    } finally {
        try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
        try { fs.unlinkSync(outputPath); } catch { /* ignore */ }
    }
}

function pythonScoresFromRow(pythonRow) {
    const scores = {};
    if (!pythonRow || typeof pythonRow !== 'object') return scores;
    for (const field of PYTHON_SCORE_FIELDS) {
        const value = Number(pythonRow[field]);
        if (Number.isFinite(value)) scores[field] = value;
    }
    return scores;
}

function mergePythonScores(rows, pythonRows) {
    if (!Array.isArray(rows) || !Array.isArray(pythonRows)) return rows;
    return rows.map((row, index) => {
        const scores = pythonScoresFromRow(pythonRows[index]);
        if (!Object.keys(scores).length) return row;
        return { ...row, scores: { ...(row.scores || {}), ...scores } };
    });
}

function applyPythonAggregate(batch, pythonResult) {
    const aggregate = pythonResult && pythonResult.aggregate;
    if (!aggregate || typeof aggregate !== 'object') return batch;
    const next = { ...(batch || {}) };
    for (const field of PYTHON_SCORE_FIELDS) {
        const value = Number(aggregate[field]);
        if (Number.isFinite(value)) next[`mean_${field}`] = value;
    }
    return next;
}

async function runAgentsAuditPath({ questions, kpList, lang, meta }) {
    const auditMeta = meta || {};
    const agentsResult = await runAgentsQualityAudit({ questions, kpList, lang, meta: auditMeta });
    if (!agentsResult) return null;

    const refinedQuestions = agentsResult.questions || questions;
    const samples = buildDiagnosticEvalSamples(refinedQuestions, kpList, lang, {
        gradeGuidance: auditMeta.gradeGuidance,
    });

    const pythonOutcome = await runPythonRagas(samples, agentsResult.batch_id);
    if (pythonOutcome.error) {
        console.error('[ragas] python relevancy failed (agents path):', pythonOutcome.error.message || pythonOutcome.error);
    }

    const pythonResult = pythonOutcome.result;
    let rows = agentsResult.rows || [];
    if (pythonResult && pythonResult.rows) {
        rows = mergePythonScores(rows, pythonResult.rows);
    }

    const batch = applyPythonAggregate({ ...(agentsResult.batch || {}) }, pythonResult);

    let status = agentsResult.status || 'ok';
    if (pythonOutcome.error) status = 'partial';

    const auditEntry = {
        schema_version: 2,
        batch_id: agentsResult.batch_id,
        at: agentsResult.at || new Date().toISOString(),
        question_count: refinedQuestions.length,
        lang: lang || 'en',
        meta: auditLogMeta(auditMeta),
        batch,
        rows,
        aggregate: pythonResult && pythonResult.aggregate ? pythonResult.aggregate : null,
        status,
        refine_rounds: agentsResult.refine_rounds || 0,
        source: 'agents-service',
        questions: refinedQuestions,
    };

    fs.appendFileSync(AUDIT_LOG, JSON.stringify(auditEntry) + '\n', 'utf8');

    if (auditMeta.pool && isFeedbackStoreEnabled() && rows.length) {
        try {
            await persistDiagnosticFeedback(auditMeta.pool, auditEntry, refinedQuestions);
        } catch (err) {
            console.error('[feedback] persist failed:', err && err.message ? err.message : err);
        }
    }

    console.log('[agents] quality audit complete:', {
        batch_id: auditEntry.batch_id,
        questions: refinedQuestions.length,
        status: auditEntry.status,
        refine_rounds: auditEntry.refine_rounds,
        batch: auditEntry.batch,
        log: AUDIT_LOG,
    });

    return auditEntry;
}

function mergeAuditRows(ruleRows, pythonRows, judgeRows) {
    return ruleRows.map((row, index) => {
        const pythonRow = Array.isArray(pythonRows) ? pythonRows[index] : null;
        const judgeRow = Array.isArray(judgeRows) ? judgeRows[index] : null;
        const scores = pythonScoresFromRow(pythonRow);
        if (judgeRow && judgeRow.scores && typeof judgeRow.scores === 'object') {
            Object.assign(scores, judgeRow.scores);
        }

        const merged = { ...row };
        if (Object.keys(scores).length) merged.scores = scores;
        if (judgeRow && judgeRow.judge_reasons && Object.keys(judgeRow.judge_reasons).length) {
            merged.judge_reasons = judgeRow.judge_reasons;
        }
        if (judgeRow && judgeRow.error) merged.judge_error = judgeRow.error;
        return merged;
    });
}

async function runRagasAudit({ questions, kpList, lang, meta }) {
    if (!isDiagnosticAuditEnabled()) return null;
    if (!Array.isArray(questions) || !questions.length) return null;

    if (isAgentsServiceEnabled()) {
        try {
            return await runAgentsAuditPath({ questions, kpList, lang, meta });
        } catch (err) {
            console.error('[agents] audit failed, falling back to node path:', err && err.message ? err.message : err);
        }
    }

    const batchId = crypto.randomUUID();
    const auditMeta = meta || {};

    let ruleResult = null;
    if (isDiagnosticRulesEnabled()) {
        ruleResult = runDiagnosticRules(questions, kpList, {
            lang,
            knowledgePointIdsPlan: auditMeta.knowledgePointIdsPlan,
        });
    }

    const samples = buildDiagnosticEvalSamples(questions, kpList, lang, {
        gradeGuidance: auditMeta.gradeGuidance,
    });

    const [judgeOutcome, pythonOutcome] = await Promise.all([
        isDiagnosticJudgeEnabled() ? runDiagnosticJudge(samples) : Promise.resolve({ rows: [], batch: {} }),
        runPythonRagas(samples, batchId),
    ]);

    if (pythonOutcome.error) {
        console.error('[ragas] python audit failed:', pythonOutcome.error.message || pythonOutcome.error);
        if (pythonOutcome.error.stderr) {
            console.error('[ragas] stderr:', pythonOutcome.error.stderr.slice(0, 2000));
        }
    }

    const pythonResult = pythonOutcome.result;
    const judgeResult = judgeOutcome;

    const batch = applyPythonAggregate({
        ...(ruleResult && ruleResult.batch ? ruleResult.batch : {}),
        ...(judgeResult && judgeResult.batch ? judgeResult.batch : {}),
    }, pythonResult);

    const rows = ruleResult
        ? mergeAuditRows(
            ruleResult.rows,
            pythonResult && pythonResult.rows,
            judgeResult && judgeResult.rows
        )
        : null;

    let status = 'ok';
    if (pythonOutcome.error && judgeResult.rows.some((r) => r.error)) {
        status = ruleResult ? 'partial' : 'error';
    } else if (pythonOutcome.error) {
        status = ruleResult ? 'partial' : 'error';
    } else if (judgeResult.rows.some((r) => r.error) && isDiagnosticJudgeEnabled()) {
        status = ruleResult ? 'partial' : 'ok';
    } else if (!pythonResult && isRagasAuditEnabled() && !judgeResult.rows.length) {
        status = ruleResult ? 'rules_only' : 'empty';
    } else if (!pythonResult && isRagasAuditEnabled() && judgeResult.rows.length) {
        status = ruleResult ? 'ok' : 'ok';
    }

    const auditEntry = {
        schema_version: 2,
        batch_id: batchId,
        at: new Date().toISOString(),
        question_count: questions.length,
        lang: lang || 'en',
        meta: auditLogMeta(auditMeta),
        batch,
        rows,
        aggregate: pythonResult && pythonResult.aggregate ? pythonResult.aggregate : null,
        status,
    };

    fs.appendFileSync(AUDIT_LOG, JSON.stringify(auditEntry) + '\n', 'utf8');

    if (meta.pool && isFeedbackStoreEnabled() && rows && rows.length) {
        try {
            await persistDiagnosticFeedback(meta.pool, auditEntry, questions);
        } catch (err) {
            console.error('[feedback] persist failed:', err && err.message ? err.message : err);
        }
    }

    console.log('[ragas] audit complete:', {
        batch_id: batchId,
        questions: questions.length,
        status: auditEntry.status,
        batch: auditEntry.batch,
        log: AUDIT_LOG,
    });

    return auditEntry;
}

/**
 * Queue diagnostic audit after diagnostic returns (non-blocking for HTTP response).
 */
async function promoteDatasetRows(rows, { force = false, reason = 'low_score' } = {}) {
    if (!langsmithKeySet() || !Array.isArray(rows) || !rows.length) {
        return { added: 0, reason: 'disabled' };
    }
    fs.mkdirSync(INBOX_DIR, { recursive: true });
    const inputPath = fsPath.join(INBOX_DIR, `${crypto.randomUUID()}.promote.jsonl`);
    fs.writeFileSync(inputPath, rows.map((row) => JSON.stringify(row)).join('\n') + '\n', 'utf8');
    const python = resolvePythonExecutable();
    const envLocal = fsPath.resolve(__dirname, '..', '..', '..', '.env.local');
    const args = [LANGSMITH_LOOP_SCRIPT, 'promote', '--input', inputPath, '--reason', reason];
    if (force) args.push('--force');
    try {
        const { stdout } = await runProcess(python, args, {
            PYTHONIOENCODING: 'utf-8',
            DOTENV_PATH: envLocal,
        });
        const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
        return line ? JSON.parse(line) : { added: 0 };
    } finally {
        try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
    }
}

async function promoteUserFeedback(pool, { questionId, comment, category }) {
    const qRes = await pool.query(
        `SELECT q.content_cn, q.content_en, q.answer_cn, q.answer_en,
                q.explanation_cn, q.explanation_en, q.knowledge_point_id,
                k.name_en, k.name_cn, k.description
         FROM questions q
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
         WHERE q.id = $1
         LIMIT 1`,
        [questionId]
    );
    const q = qRes.rows[0];
    if (!q) return;
    const question = q.content_en || q.content_cn || '';
    const answer = q.answer_en || q.answer_cn || '';
    if (!question) return;
    const kpText = [q.name_en || q.name_cn, q.description].filter(Boolean).join(': ');
    await promoteDatasetRows([{
        question,
        answer,
        contexts: kpText ? [kpText] : ['(no knowledge-point context)'],
        ground_truth: q.explanation_en || q.explanation_cn || answer,
        knowledge_point_id: q.knowledge_point_id != null ? Number(q.knowledge_point_id) : null,
        reason: 'user_feedback',
        category: category || 'other',
        comment: String(comment || '').slice(0, 500),
    }], { force: true, reason: 'user_feedback' });
}

function queueUserFeedbackDatasetCase(pool, { questionId, comment, category } = {}) {
    if (!langsmithKeySet() || !pool) return;
    const qid = Number(questionId);
    if (!Number.isInteger(qid)) return;
    setImmediate(() => {
        promoteUserFeedback(pool, { questionId: qid, comment, category }).catch((err) => {
            console.error('[langsmith] feedback dataset failed:', err && err.message ? err.message : err);
        });
    });
}

function queueRagasAudit(opts) {
    if (!isDiagnosticAuditEnabled()) return;

    auditChain = auditChain
        .then(() => runRagasAudit(opts))
        .catch((err) => {
            console.error('[ragas] audit failed:', err && err.message ? err.message : err);
            if (err && err.stderr) console.error('[ragas] stderr:', err.stderr.slice(0, 2000));
        });
}

module.exports = {
    isRagasAuditEnabled,
    isDiagnosticRulesEnabled,
    isDiagnosticJudgeEnabled,
    isDiagnosticAuditEnabled,
    buildDiagnosticEvalSamples,
    auditLogMeta,
    queueRagasAudit,
    queueUserFeedbackDatasetCase,
    buildPythonEvalArgs,
    runRagasAudit,
    runDiagnosticRules,
    runDiagnosticJudge,
    AUDIT_LOG,
};
