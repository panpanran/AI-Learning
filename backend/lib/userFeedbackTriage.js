'use strict';

/**
 * FS-20260907-user-feedback-phase2 + FS-20260907-feedback-ai-apply-cae
 * + FS-20260919-history-rescore-after-feedback
 * Triage parent/student feedback: AI may fix content / answer / explanation only.
 * Applying a new bank answer also rewrites history.correct for that question.
 */

const { assessAndRepair, contentOptionsHash, integrityReason } = require('./questionIntegrity');

const AUTO_APPLY = String(process.env.USER_FEEDBACK_AUTO_APPLY ?? '1').trim() !== '0';
const APPLY_MIN_CONFIDENCE = Math.min(
    1,
    Math.max(0, Number(process.env.USER_FEEDBACK_APPLY_MIN_CONFIDENCE) || 0.75)
);

let triageChain = Promise.resolve();

function normalizeAnswerText(s) {
    return String(s || '')
        .trim()
        .toLowerCase()
        .replace(/,/g, '')
        .replace(/\s+/g, ' ');
}

// A digit, '.' or '/' right after a numeric match means a different number ("500" is not "50", "3/4" is not "3").
const NUMERIC_CONTINUATION = /[0-9./]/;

function startsWithAtBoundary(long, short) {
    if (!long.startsWith(short)) return false;
    const next = long.charAt(short.length);
    return !next || !NUMERIC_CONTINUATION.test(next);
}

function containsAtBoundary(hay, needle) {
    let i = hay.indexOf(needle);
    while (i >= 0) {
        const before = i > 0 ? hay.charAt(i - 1) : '';
        const after = hay.charAt(i + needle.length);
        if ((!before || !NUMERIC_CONTINUATION.test(before)) && (!after || !NUMERIC_CONTINUATION.test(after))) {
            return true;
        }
        i = hay.indexOf(needle, i + 1);
    }
    return false;
}

function answersMatch(a, b) {
    const x = normalizeAnswerText(a);
    const y = normalizeAnswerText(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isFinite(nx) && Number.isFinite(ny)) return nx === ny;
    // allow "800" vs "800 apples" / "500个"
    return startsWithAtBoundary(x, y) || startsWithAtBoundary(y, x);
}

function historyAnswerIsCorrect(given, answerCn, answerEn) {
    return answersMatch(given, answerCn) || answersMatch(given, answerEn);
}

function proposedWritesAnswer(proposed) {
    if (!proposed || typeof proposed !== 'object') return false;
    const cn = proposed.answer_cn != null ? String(proposed.answer_cn).trim() : '';
    const en = proposed.answer_en != null ? String(proposed.answer_en).trim() : '';
    return Boolean(cn || en);
}

/**
 * Rewrite history.correct for every attempt of this question against current bank answers.
 * Idempotent.
 */
async function rescoreHistoryForQuestion(pool, questionId) {
    const empty = { updated: 0, correctTrue: 0, correctFalse: 0, skipped: true, question_id: null };
    const qid = Number(questionId);
    if (!pool || !Number.isInteger(qid)) return empty;

    const qRes = await pool.query(
        `SELECT answer_cn, answer_en FROM questions WHERE id = $1 LIMIT 1`,
        [qid]
    );
    const question = qRes && qRes.rows && qRes.rows[0];
    if (!question) return { ...empty, question_id: qid };

    const hRes = await pool.query(
        `SELECT id, given_answer, correct FROM history WHERE question_id = $1`,
        [qid]
    );
    const rows = (hRes && hRes.rows) || [];
    const trueIds = [];
    const falseIds = [];
    let correctTrue = 0;
    let correctFalse = 0;
    let updated = 0;
    for (const row of rows) {
        const next = historyAnswerIsCorrect(row.given_answer, question.answer_cn, question.answer_en);
        if (next) correctTrue += 1;
        else correctFalse += 1;
        if (Boolean(row.correct) === next) continue;
        updated += 1;
        if (next) trueIds.push(row.id);
        else falseIds.push(row.id);
    }
    if (trueIds.length) {
        await pool.query(
            `UPDATE history SET correct = $1 WHERE id = ANY($2::int[])`,
            [true, trueIds]
        );
    }
    if (falseIds.length) {
        await pool.query(
            `UPDATE history SET correct = $1 WHERE id = ANY($2::int[])`,
            [false, falseIds]
        );
    }
    return {
        updated,
        correctTrue,
        correctFalse,
        skipped: false,
        question_id: qid,
    };
}

function parseMetadata(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(String(raw));
    } catch {
        return null;
    }
}

// Estimation questions are answered from rounded operands, so the exact result is not the bank answer.
const ESTIMATION_CONTEXT = /estimat|round|approx|估算|四舍五入|近似/i;

function computeMathResult(metadata) {
    const meta = metadata && typeof metadata === 'object' ? metadata : null;
    if (!meta) return null;
    if (ESTIMATION_CONTEXT.test(String(meta.context || ''))) return null;
    const type = meta.type != null ? String(meta.type).toLowerCase() : '';
    const nums = Array.isArray(meta.nums)
        ? meta.nums.map((n) => Number(n)).filter((n) => Number.isFinite(n))
        : [];
    if (!nums.length) return null;

    let value = null;
    if (type === 'addition') value = nums.reduce((a, b) => a + b, 0);
    else if (type === 'subtraction' && nums.length >= 2) value = nums[0] - nums[1];
    else if (type === 'multiplication') value = nums.reduce((a, b) => a * b, 1);
    else if (type === 'division' && nums.length >= 2 && nums[1] !== 0) {
        value = nums[0] / nums[1];
        if (Number.isInteger(nums[0]) && Number.isInteger(nums[1]) && nums[0] % nums[1] === 0) {
            value = nums[0] / nums[1];
        }
    } else return null;

    if (!Number.isFinite(value)) return null;
    // Prefer integer string when exact
    if (Number.isInteger(value) || Math.abs(value - Math.round(value)) < 1e-9) {
        return String(Math.round(value));
    }
    return String(Number(value.toFixed(6)).toString());
}

function extractOptionTexts(options) {
    const out = [];
    if (!options) return out;
    let parsed = options;
    if (typeof options === 'string') {
        try { parsed = JSON.parse(options); } catch { return out; }
    }
    if (Array.isArray(parsed)) {
        for (const o of parsed) out.push(String(o));
        return out;
    }
    if (parsed && typeof parsed === 'object') {
        for (const lang of ['zh', 'en', 'cn']) {
            if (Array.isArray(parsed[lang])) {
                for (const o of parsed[lang]) out.push(String(o));
            }
        }
    }
    return out;
}

function findMatchingOption(options, expected) {
    const texts = extractOptionTexts(options);
    for (const t of texts) {
        if (answersMatch(t, expected)) return t;
    }
    // Prefer option that contains the numeric expected as whole token
    const exp = normalizeAnswerText(expected);
    if (!exp) return null;
    for (const t of texts) {
        const n = normalizeAnswerText(t);
        if (containsAtBoundary(n, exp)) return t;
    }
    return null;
}

/**
 * Map a child's given answer onto bank answers for both languages.
 * Bilingual options are paired by index, so a zh match yields the en option at the same slot.
 * Returns { answer_cn, answer_en } or null when the given answer matches no option.
 */
function resolveGivenAnswerForOptions(options, given) {
    const g = String(given || '').trim();
    if (!g) return null;
    if (!options) return { answer_cn: g, answer_en: g };

    const opts = normalizeOptionsObject(options);
    const zh = opts && Array.isArray(opts.zh) ? opts.zh.map(String) : null;
    const en = opts && Array.isArray(opts.en) ? opts.en.map(String) : null;
    if (zh || en) {
        const zhHit = zh ? findMatchingOption(zh, g) : null;
        if (zhHit != null) {
            const i = zh.indexOf(zhHit);
            return { answer_cn: zhHit, answer_en: en && en[i] != null ? en[i] : zhHit };
        }
        const enHit = en ? findMatchingOption(en, g) : null;
        if (enHit != null) {
            const i = en.indexOf(enHit);
            return { answer_cn: zh && zh[i] != null ? zh[i] : enHit, answer_en: enHit };
        }
        return null;
    }

    const opt = findMatchingOption(options, g);
    return opt != null ? { answer_cn: opt, answer_en: opt } : null;
}

function safeParseJsonObject(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        const start = raw.indexOf('{');
        const end = raw.lastIndexOf('}');
        if (start >= 0 && end > start) {
            try {
                return JSON.parse(raw.slice(start, end + 1));
            } catch {
                return null;
            }
        }
    }
    return null;
}

async function llmProposeFix({ aiClient, createChatCompletionJson, question, feedback }) {
    if (!aiClient || typeof createChatCompletionJson !== 'function') {
        return null;
    }
    const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
    const payload = {
        comment: feedback.comment,
        category_hint: feedback.category,
        given_answer: feedback.given_answer,
        question: {
            content_cn: question.content_cn,
            content_en: question.content_en,
            answer_cn: question.answer_cn,
            answer_en: question.answer_en,
            explanation_cn: question.explanation_cn,
            explanation_en: question.explanation_en,
            options: question.options,
            metadata: question.metadata,
        },
    };

    const completion = await createChatCompletionJson(aiClient, {
        model,
        temperature: 0,
        max_tokens: 1200,
        messages: [
            {
                role: 'system',
                content:
                    'You triage parent feedback on a multiple-choice question. Return strict JSON only. '
                    + 'You may fix ONLY these fields: question stem (content), correct answer, and explanation '
                    + '(both Chinese and English). Do NOT invent new options, change option lists, KP, or metadata. '
                    + 'If the correct answer changes, it MUST be exactly one of the existing options. '
                    + 'If no existing option is correct, or two options are equally correct (a tie), do NOT pick one: '
                    + 'set category=wrong_question, dismiss=false, proposed_fix=null, and say in reason that the options have no single correct answer. '
                    + 'Rounding rule: look at the tens digit; if it is 0-4 round down to the lower hundred, if 5-9 round up. '
                    + 'Example: 548→500, 639→600, sum=1100. '
                    + 'reason must be ONE short coherent sentence (max 200 chars). Never contradict yourself. '
                    + 'If the bank answer and explanation are already correct, set dismiss=true, category=not_a_bug, proposed_fix=null. '
                    + 'Do not dismiss only because the student picked the keyed answer. '
                    + 'If the comment says a chart, graph, or figure is missing, set category=wrong_question, dismiss=false, proposed_fix=null. '
                    + 'If the comment says two choices are the same, or any number in a range would be right, and you agree, set category=wrong_question, dismiss=false, proposed_fix=null. '
                    + 'If the explanation names the wrong place (hundreds vs tens vs thousands), fix the explanation and do not dismiss. '
                    + 'If feedback is about student difficulty (not a content bug), set dismiss=true.',
            },
            {
                role: 'user',
                content:
                    `Input:\n${JSON.stringify(payload)}\n\n`
                    + 'Return JSON:\n'
                    + '{\n'
                    + '  "category": "wrong_answer"|"wrong_explanation"|"wrong_question"|"too_hard"|"too_easy"|"other"|"not_a_bug",\n'
                    + '  "dismiss": boolean,\n'
                    + '  "reason": "short English reason",\n'
                    + '  "confidence": 0.0-1.0,\n'
                    + '  "proposed_fix": {\n'
                    + '     "content_cn": string|null,\n'
                    + '     "content_en": string|null,\n'
                    + '     "answer_cn": string|null,\n'
                    + '     "answer_en": string|null,\n'
                    + '     "explanation_cn": string|null,\n'
                    + '     "explanation_en": string|null\n'
                    + '  }|null\n'
                    + '}\n'
                    + 'Only include fields that should change. Omit or null fields that stay the same. '
                    + 'If unsure, set proposed_fix null and dismiss false with lower confidence. '
                    + 'Keep "reason" short and non-contradictory.',
            },
        ],
    });

    const text = completion && completion.choices && completion.choices[0]
        && completion.choices[0].message
        ? completion.choices[0].message.content
        : '';
    return safeParseJsonObject(text);
}

function normalizeOptionsObject(options) {
    if (!options) return null;
    if (typeof options === 'string') {
        try { return JSON.parse(options); } catch { return null; }
    }
    return options;
}

function proposedAnswersConsistentWithOptions(question, proposed) {
    if (!proposed) return false;
    const opts = normalizeOptionsObject(question.options);
    const hasAnyAnswer = !!(proposed.answer_cn || proposed.answer_en);
    if (!hasAnyAnswer) {
        // content/explanation-only fix is OK
        return !!(proposed.content_cn || proposed.content_en
            || proposed.explanation_cn || proposed.explanation_en);
    }
    if (!opts) return false;

    if (Array.isArray(opts.zh) && proposed.answer_cn) {
        if (!findMatchingOption({ zh: opts.zh }, proposed.answer_cn)) return false;
    }
    if (Array.isArray(opts.en) && proposed.answer_en) {
        if (!findMatchingOption({ en: opts.en }, proposed.answer_en)) return false;
    }
    if (!Array.isArray(opts.zh) && !Array.isArray(opts.en)) {
        const a = proposed.answer_cn || proposed.answer_en;
        if (a && !findMatchingOption(opts, a)) return false;
    }
    // If only one language provided, still require it match some option text
    if (proposed.answer_cn && !Array.isArray(opts.zh) && Array.isArray(opts.en)) {
        if (!findMatchingOption(opts, proposed.answer_cn)) return false;
    }
    if (proposed.answer_en && !Array.isArray(opts.en) && Array.isArray(opts.zh)) {
        if (!findMatchingOption(opts, proposed.answer_en)) return false;
    }
    return true;
}

function fieldChanged(oldVal, newVal) {
    if (newVal == null || String(newVal).trim() === '') return false;
    return String(oldVal || '').trim() !== String(newVal).trim();
}

function hasCaeChange(question, proposed) {
    if (!proposed) return false;
    return fieldChanged(question.content_cn, proposed.content_cn)
        || fieldChanged(question.content_en, proposed.content_en)
        || fieldChanged(question.answer_cn, proposed.answer_cn)
        || fieldChanged(question.answer_en, proposed.answer_en)
        || fieldChanged(question.explanation_cn, proposed.explanation_cn)
        || fieldChanged(question.explanation_en, proposed.explanation_en);
}

function canAutoApplyLlm(question, proposed, confidence) {
    if (!AUTO_APPLY || !proposed) return false;
    const conf = Number(confidence);
    if (!Number.isFinite(conf) || conf < APPLY_MIN_CONFIDENCE) return false;
    if (!proposedAnswersConsistentWithOptions(question, proposed)) return false;
    if (!hasCaeChange(question, proposed)) return false;
    return true;
}

function buildMathProposedFix(question, expected) {
    const optZh = findMatchingOption(
        (question.options && question.options.zh) ? { zh: question.options.zh } : question.options,
        expected
    );
    const optEn = findMatchingOption(
        (question.options && question.options.en) ? { en: question.options.en } : question.options,
        expected
    );
    // Fall back: search all options
    const any = findMatchingOption(question.options, expected);
    const answer_cn = optZh || any || expected;
    const answer_en = optEn || any || expected;
    return {
        answer_cn,
        answer_en,
        explanation_cn: `正确答案是 ${answer_cn}。`,
        explanation_en: `The correct answer is ${answer_en}.`,
        reason: `Deterministic math check expects ${expected}`,
        confidence: 0.95,
        auto_applicable: true,
        source: 'math_verify',
    };
}

function canAutoApplyMath(question, proposed) {
    if (!proposed) return false;
    const expected = computeMathResult(parseMetadata(question.metadata));
    if (!expected) return false;

    const storedWrong =
        !answersMatch(question.answer_cn, expected) && !answersMatch(question.answer_en, expected);
    const proposedOk =
        answersMatch(proposed.answer_cn, expected) || answersMatch(proposed.answer_en, expected)
        || answersMatch(proposed.answer_cn, findMatchingOption(question.options, expected))
        || answersMatch(proposed.answer_en, findMatchingOption(question.options, expected));

    // Must have a matching option for MCQ banks
    const opt = findMatchingOption(question.options, expected);
    if (!opt) return false;

    if (storedWrong && proposedOk) return true;

    // Explanation-only: answer already correct, but explanation fields provided
    const answerAlreadyOk =
        answersMatch(question.answer_cn, expected) || answersMatch(question.answer_en, expected);
    if (answerAlreadyOk && (proposed.explanation_cn || proposed.explanation_en)) {
        return true;
    }
    return false;
}

async function applyProposedFix(pool, questionId, proposed) {
    const fields = [];
    const params = [];
    const setIf = (col, val) => {
        if (val == null || String(val).trim() === '') return;
        params.push(String(val));
        fields.push(`${col} = $${params.length}`);
    };
    setIf('content_cn', proposed.content_cn);
    setIf('content_en', proposed.content_en);
    setIf('answer_cn', proposed.answer_cn);
    setIf('answer_en', proposed.answer_en);
    setIf('explanation_cn', proposed.explanation_cn);
    setIf('explanation_en', proposed.explanation_en);
    if (!fields.length) return false;
    const wroteAnswer = proposedWritesAnswer(proposed);
    params.push(questionId);
    await pool.query(
        `UPDATE questions SET ${fields.join(', ')} WHERE id = $${params.length}`,
        params
    );
    if (wroteAnswer) {
        try {
            await rescoreHistoryForQuestion(pool, questionId);
        } catch (e) {
            console.error(
                '[user-feedback-triage] history rescore failed:',
                e && e.message ? e.message : e
            );
        }
    }
    return true;
}

const SNAPSHOT_FIELDS = [
    'content_cn', 'content_en', 'answer_cn', 'answer_en', 'explanation_cn', 'explanation_en', 'options',
];

function pickQuestionSnapshot(question) {
    const out = {};
    for (const k of SNAPSHOT_FIELDS) out[k] = question && question[k] != null ? question[k] : null;
    return out;
}

/**
 * Store the pre-fix question on the feedback row (first apply only), then apply the fix.
 * Re-applies keep the earliest snapshot so Reject restores what the child actually saw.
 */
async function applyFixWithSnapshot(pool, feedbackId, questionId, proposed) {
    const qRes = await pool.query(
        `SELECT id, content_cn, content_en, answer_cn, answer_en, explanation_cn, explanation_en, options
         FROM questions WHERE id = $1 LIMIT 1`,
        [questionId]
    );
    const question = qRes && qRes.rows && qRes.rows[0];
    if (question) {
        await pool.query(
            `UPDATE user_question_feedback
             SET original_snapshot = $2::jsonb
             WHERE id = $1 AND original_snapshot IS NULL`,
            [feedbackId, JSON.stringify(pickQuestionSnapshot(question))]
        );
    }
    return applyProposedFix(pool, questionId, proposed);
}

// Writes every CAE field verbatim (including empty ones) so fields the fix added are cleared too.
async function restoreQuestionFromSnapshot(pool, questionId, snap) {
    await pool.query(
        `UPDATE questions
         SET content_cn = $1, content_en = $2, answer_cn = $3, answer_en = $4,
             explanation_cn = $5, explanation_en = $6
         WHERE id = $7`,
        [
            snap.content_cn ?? null, snap.content_en ?? null,
            snap.answer_cn ?? null, snap.answer_en ?? null,
            snap.explanation_cn ?? null, snap.explanation_en ?? null,
            questionId,
        ]
    );
    try {
        await rescoreHistoryForQuestion(pool, questionId);
    } catch (e) {
        console.error(
            '[user-feedback-triage] history rescore after revert failed:',
            e && e.message ? e.message : e
        );
    }
    if (snap && Object.prototype.hasOwnProperty.call(snap, 'metadata')) {
        const hash = contentOptionsHash(snap);
        await pool.query(
            `UPDATE questions
             SET metadata = $1::jsonb,
                 content_options_hash = $2
             WHERE id = $3`,
            [snap.metadata == null ? null : JSON.stringify(snap.metadata), hash, questionId]
        );
    }
}

/**
 * Human decision on a triage proposal.
 * action: accept | reject
 */
async function decideUserFeedback(pool, {
    feedbackId,
    userIds,
    action,
}) {
    const id = Number(feedbackId);
    const act = String(action || '').toLowerCase();
    if (!pool || !Number.isInteger(id) || !['accept', 'reject'].includes(act)) {
        const err = new Error('feedback_id and action (accept|reject) required');
        err.status = 400;
        throw err;
    }
    const ids = (Array.isArray(userIds) ? userIds : [])
        .map((x) => Number(x))
        .filter(Number.isInteger);
    if (!ids.length) {
        const err = new Error('Unauthorized');
        err.status = 401;
        throw err;
    }

    const fbRes = await pool.query(
        `SELECT * FROM user_question_feedback WHERE id = $1 AND user_id = ANY($2::int[]) LIMIT 1`,
        [id, ids]
    );
    const feedback = fbRes.rows[0];
    if (!feedback) {
        const err = new Error('feedback not found');
        err.status = 404;
        throw err;
    }
    if (act === 'reject' && feedback.status === 'dismissed') {
        return { id, status: feedback.status, skipped: true };
    }

    if (act === 'reject' && feedback.status === 'applied') {
        const snap = feedback.original_snapshot && typeof feedback.original_snapshot === 'object'
            ? feedback.original_snapshot
            : null;
        if (!snap) {
            const err = new Error('No original snapshot for this fix; cannot restore.');
            err.status = 409;
            throw err;
        }
        await restoreQuestionFromSnapshot(pool, feedback.question_id, snap);
        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'dismissed',
                 proposed_fix = COALESCE(proposed_fix, '{}'::jsonb) || $2::jsonb
             WHERE id = $1`,
            [id, JSON.stringify({ human_decision: 'reject', reverted: true })]
        );
        return { id, status: 'dismissed', reverted: true, question_id: feedback.question_id };
    }

    if (act === 'reject') {
        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'dismissed',
                 proposed_fix = COALESCE(proposed_fix, '{}'::jsonb) || $2::jsonb
             WHERE id = $1`,
            [id, JSON.stringify({ human_decision: 'reject' })]
        );
        return { id, status: 'dismissed' };
    }

    // accept
    let proposed = feedback.proposed_fix && typeof feedback.proposed_fix === 'object'
        ? { ...feedback.proposed_fix }
        : null;
    let hasCae = proposed && (
        proposed.content_cn || proposed.content_en
        || proposed.answer_cn || proposed.answer_en
        || proposed.explanation_cn || proposed.explanation_en
    );

    const qRes = await pool.query(
        `SELECT id, options, answer_cn, answer_en, content_cn, content_en,
                explanation_cn, explanation_en, metadata
         FROM questions WHERE id = $1 LIMIT 1`,
        [feedback.question_id]
    );
    const question = qRes.rows[0];
    if (!question) {
        const err = new Error('question not found');
        err.status = 404;
        throw err;
    }

    // Parent override: if AI only left a reason, Accept can apply the child's given answer
    // when it matches an existing option.
    if (!hasCae) {
        const answers = resolveGivenAnswerForOptions(question.options, feedback.given_answer);
        if (answers) {
            proposed = {
                ...(proposed || {}),
                ...answers,
                reason: (proposed && proposed.reason)
                    ? `${proposed.reason}; parent accepted given answer`
                    : 'Parent accepted given answer from feedback',
                source: 'human_given_answer',
                confidence: 1,
            };
            hasCae = true;
        }
    }

    if (!hasCae || !proposed) {
        const err = new Error('No proposed content/answer/explanation to apply. Re-analyze first, or provide a given answer that matches an option.');
        err.status = 400;
        throw err;
    }

    // Soft gate: if answers present, prefer option consistency (human override still allowed if no options)
    if ((proposed.answer_cn || proposed.answer_en) && question.options) {
        if (!proposedAnswersConsistentWithOptions(question, proposed)) {
            const err = new Error('Proposed answer is not among existing options');
            err.status = 400;
            throw err;
        }
    }

    await applyFixWithSnapshot(pool, id, question.id, proposed);
    await pool.query(
        `UPDATE user_question_feedback
         SET status = 'applied',
             proposed_fix = COALESCE(proposed_fix, '{}'::jsonb) || $2::jsonb,
             applied_at = NOW()
         WHERE id = $1`,
        [id, JSON.stringify({ human_decision: 'accept', applied_by: 'review_ui', ...proposed })]
    );
    return { id, status: 'applied', question_id: question.id };
}

const RETIRE_ALLOWED_USERNAMES = String(process.env.RETIRE_ALLOWED_USERNAMES || 'maxpan,panpanr')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

function canRetireQuestions(username) {
    const u = String(username || '').trim().toLowerCase();
    return Boolean(u) && RETIRE_ALLOWED_USERNAMES.includes(u);
}

async function loadOwnedFeedback(pool, feedbackId, userIds) {
    const id = Number(feedbackId);
    const ids = (Array.isArray(userIds) ? userIds : []).map(Number).filter(Number.isInteger);
    if (!pool || !Number.isInteger(id) || !ids.length) {
        const err = new Error('feedback not found');
        err.status = 404;
        throw err;
    }
    const r = await pool.query(
        `SELECT id, question_id, status, proposed_fix FROM user_question_feedback
         WHERE id = $1 AND user_id = ANY($2::int[]) LIMIT 1`,
        [id, ids]
    );
    const feedback = r.rows[0];
    if (!feedback || feedback.question_id == null) {
        const err = new Error('feedback not found');
        err.status = 404;
        throw err;
    }
    return feedback;
}

function assertCanRetire(username) {
    if (!canRetireQuestions(username)) {
        const err = new Error('Not allowed to retire questions');
        err.status = 403;
        throw err;
    }
}

async function retireQuestionForFeedback(pool, { feedbackId, userIds, username, reason }) {
    assertCanRetire(username);
    const feedback = await loadOwnedFeedback(pool, feedbackId, userIds);
    const why = reason != null && String(reason).trim()
        ? String(reason).trim().slice(0, 500)
        : 'Retired from feedback review';
    const qRes = await pool.query(
        `UPDATE questions
         SET retired_at = COALESCE(retired_at, NOW()),
             retired_reason = COALESCE(retired_reason, $2),
             retired_by_feedback_id = COALESCE(retired_by_feedback_id, $3)
         WHERE id = $1
         RETURNING id, retired_at`,
        [feedback.question_id, why, feedback.id]
    );
    if (!qRes.rows[0]) {
        const err = new Error('question not found');
        err.status = 404;
        throw err;
    }
    await pool.query(
        `UPDATE user_question_feedback
         SET status = 'dismissed',
             proposed_fix = COALESCE(proposed_fix, '{}'::jsonb) || $2::jsonb
         WHERE id = $1`,
        [feedback.id, JSON.stringify({ human_decision: 'retire' })]
    );
    return { question_id: Number(feedback.question_id), retired_at: qRes.rows[0].retired_at };
}

async function unretireQuestionForFeedback(pool, { feedbackId, userIds, username }) {
    assertCanRetire(username);
    const feedback = await loadOwnedFeedback(pool, feedbackId, userIds);
    await pool.query(
        `UPDATE questions
         SET retired_at = NULL, retired_reason = NULL, retired_by_feedback_id = NULL
         WHERE id = $1`,
        [feedback.question_id]
    );
    return { question_id: Number(feedback.question_id) };
}

async function listUserFeedback(pool, {
    userIds,
    status = 'all',
    limit = 50,
}) {
    const ids = (Array.isArray(userIds) ? userIds : [])
        .map((x) => Number(x))
        .filter(Number.isInteger);
    if (!pool || !ids.length) return [];

    const lim = Math.max(1, Math.min(100, Number(limit) || 50));
    const raw = String(status == null ? 'all' : status).trim();
    const statuses = raw === '' || raw.toLowerCase() === 'all'
        ? []
        : raw.split(',').map((s) => s.trim()).filter(Boolean);

    const params = [ids];
    let statusClause = '';
    if (statuses.length) {
        params.push(statuses);
        statusClause = `AND f.status = ANY($${params.length}::text[])`;
    }
    params.push(lim);

    const r = await pool.query(
        `SELECT f.id, f.user_id, f.question_id, f.knowledge_point_id, f.grade_id, f.subject_id,
                f.category, f.comment, f.given_answer, f.status, f.proposed_fix, f.created_at, f.applied_at,
                f.original_snapshot,
                q.content_cn, q.content_en, q.answer_cn, q.answer_en,
                q.explanation_cn, q.explanation_en, q.options, q.retired_at, q.retired_reason
         FROM user_question_feedback f
         LEFT JOIN questions q ON q.id = f.question_id
         WHERE f.user_id = ANY($1::int[])
           ${statusClause}
         ORDER BY f.created_at DESC
         LIMIT $${params.length}`,
        params
    );

    return (r.rows || []).map((row) => ({
        id: Number(row.id),
        user_id: Number(row.user_id),
        question_id: row.question_id != null ? Number(row.question_id) : null,
        knowledge_point_id: row.knowledge_point_id != null ? Number(row.knowledge_point_id) : null,
        grade_id: row.grade_id != null ? Number(row.grade_id) : null,
        subject_id: row.subject_id != null ? Number(row.subject_id) : null,
        category: row.category || 'other',
        comment: row.comment || '',
        given_answer: row.given_answer || '',
        status: row.status,
        proposed_fix: row.proposed_fix || null,
        created_at: row.created_at,
        applied_at: row.applied_at,
        original: row.original_snapshot && typeof row.original_snapshot === 'object'
            ? pickQuestionSnapshot(row.original_snapshot)
            : null,
        question: {
            content_cn: row.content_cn || '',
            content_en: row.content_en || '',
            answer_cn: row.answer_cn || '',
            answer_en: row.answer_en || '',
            explanation_cn: row.explanation_cn || '',
            explanation_en: row.explanation_en || '',
            options: row.options || null,
            retired_at: row.retired_at || null,
            retired_reason: row.retired_reason || null,
        },
    }));
}

function questionSnapshot(question) {
    return {
        ...pickQuestionSnapshot(question),
        metadata: question && question.metadata != null ? question.metadata : null,
    };
}

async function persistIntegrityPatch(pool, feedbackId, before, after) {
    const fields = [];
    const params = [];
    const setText = (col, val) => {
        params.push(val == null ? null : String(val));
        fields.push(`${col} = $${params.length}`);
    };
    for (const col of ['content_cn', 'content_en', 'answer_cn', 'answer_en', 'explanation_cn', 'explanation_en']) {
        if (String(before[col] || '') !== String(after[col] || '')) setText(col, after[col] || '');
    }
    const optionsChanged = JSON.stringify(before.options || null) !== JSON.stringify(after.options || null);
    const metaChanged = JSON.stringify(before.metadata || null) !== JSON.stringify(after.metadata || null);
    if (optionsChanged) {
        params.push(after.options == null ? null : JSON.stringify(after.options));
        fields.push(`options = $${params.length}::jsonb`);
    }
    if (metaChanged) {
        params.push(after.metadata == null ? null : JSON.stringify(after.metadata));
        fields.push(`metadata = $${params.length}::jsonb`);
    }
    if (!fields.length) return false;

    await pool.query(
        `UPDATE user_question_feedback
         SET original_snapshot = $2::jsonb
         WHERE id = $1 AND original_snapshot IS NULL`,
        [feedbackId, JSON.stringify(questionSnapshot(before))]
    );

    const hash = contentOptionsHash(after);
    const clash = await pool.query(
        `SELECT id FROM questions WHERE content_options_hash = $1 AND id <> $2 LIMIT 1`,
        [hash, before.id]
    );
    if (!clash.rows.length) {
        params.push(hash);
        fields.push(`content_options_hash = $${params.length}`);
    }
    params.push(before.id);
    await pool.query(
        `UPDATE questions SET ${fields.join(', ')} WHERE id = $${params.length}`,
        params
    );
    if (String(before.answer_cn || '') !== String(after.answer_cn || '')
        || String(before.answer_en || '') !== String(after.answer_en || '')) {
        try {
            await rescoreHistoryForQuestion(pool, before.id);
        } catch (e) {
            console.error('[user-feedback-triage] history rescore failed:', e && e.message ? e.message : e);
        }
    }
    return true;
}

/**
 * Repair a reported question when the defect is arithmetic or a missing chart.
 * Structural ties stay acknowledged so they are not closed as "not a bug".
 * Returns null when this report should continue to the LLM.
 */
async function tryApplyIntegrity(pool, item) {
    const question = item && item.question;
    if (!pool || !question || !Number.isInteger(Number(question.id))) return null;
    const report = assessAndRepair(question, { mode: 'feedback' });
    if (!report.repairs.length && !report.blocking.length) return null;

    const id = Number(item.feedback_id);
    const reason = integrityReason(report);
    const answerChanged = String(question.answer_en || '') !== String(report.question.answer_en || '')
        || String(question.answer_cn || '') !== String(report.question.answer_cn || '');
    const category = report.blocking.length
        ? 'wrong_question'
        : (answerChanged ? 'wrong_answer' : 'wrong_explanation');

    if (report.repairs.length) {
        await persistIntegrityPatch(pool, id, question, report.question);
    }

    const proposed = {
        reason,
        source: 'integrity',
        repairs: report.repairs,
        blocking: report.blocking.map((issue) => issue.code),
        content_en: report.question.content_en,
        content_cn: report.question.content_cn,
        answer_en: report.question.answer_en,
        answer_cn: report.question.answer_cn,
        explanation_en: report.question.explanation_en,
        explanation_cn: report.question.explanation_cn,
        confidence: report.blocking.length ? 0.9 : 1,
    };

    if (report.blocking.length) {
        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'acknowledged',
                 category = $2,
                 proposed_fix = $3::jsonb
             WHERE id = $1`,
            [id, category, JSON.stringify(proposed)]
        );
        return { ok: true, id, status: 'acknowledged', category, source: 'integrity', proposed };
    }

    await pool.query(
        `UPDATE user_question_feedback
         SET status = 'applied',
             category = $2,
             proposed_fix = $3::jsonb,
             applied_at = NOW()
         WHERE id = $1`,
        [id, category, JSON.stringify(proposed)]
    );
    console.log('[user-feedback-triage] integrity applied', {
        feedback_id: id,
        question_id: question.id,
        repairs: report.repairs,
    });
    return { ok: true, id, status: 'applied', category, source: 'integrity', proposed };
}

/**
 * Triage one feedback row by id.
 * Prefers agents LangGraph workflow when enabled; falls back to local Express path.
 */
async function triageUserFeedbackById(pool, feedbackId, deps = {}) {
    const id = Number(feedbackId);
    if (!pool || !Number.isInteger(id)) return { ok: false, error: 'bad_id' };

    const autoApply = deps.autoApply !== undefined ? Boolean(deps.autoApply) : AUTO_APPLY;

    const loaded = await loadFeedbackItemsForTriage(pool, [id]);
    if (!loaded.length) {
        const fbRes = await pool.query(
            `SELECT id, status FROM user_question_feedback WHERE id = $1 LIMIT 1`,
            [id]
        );
        if (!fbRes.rows[0]) return { ok: false, error: 'not_found' };
        return { ok: true, skipped: true, status: fbRes.rows[0].status };
    }

    const integrity = await tryApplyIntegrity(pool, loaded[0]);
    if (integrity) return integrity;

    // Agents-first (FS-20260907-agents-feedback-triage-workflow)
    try {
        const { isAgentsFeedbackTriageEnabled, runAgentsFeedbackTriage } = require('./agentClient');
        if (isAgentsFeedbackTriageEnabled()) {
            const agentsResult = await runAgentsFeedbackTriage({
                items: loaded,
                autoApply,
                minConfidence: APPLY_MIN_CONFIDENCE,
                meta: { source: 'express_single', feedback_id: id, auto_apply: autoApply },
            });
            if (agentsResult && Array.isArray(agentsResult.items) && agentsResult.items.length) {
                const applied = await applyAgentsTriageResults(pool, agentsResult.items);
                const one = applied[0] || { ok: true, status: agentsResult.items[0].status };
                return {
                    ok: true,
                    ...one,
                    source: 'agents-service',
                    batch_id: agentsResult.batch_id,
                };
            }
        }
    } catch (err) {
        console.error(
            '[user-feedback-triage] agents failed, falling back to Express:',
            err && err.message ? err.message : err
        );
    }

    return triageUserFeedbackLocally(pool, loaded[0], { ...deps, autoApply });
}

async function loadFeedbackItemsForTriage(pool, feedbackIds) {
    const ids = (Array.isArray(feedbackIds) ? feedbackIds : [])
        .map((x) => Number(x))
        .filter(Number.isInteger);
    if (!pool || !ids.length) return [];

    const r = await pool.query(
        `SELECT f.id AS feedback_id, f.question_id, f.category, f.comment, f.given_answer, f.status,
                q.id AS q_id, q.content_cn, q.content_en, q.options, q.metadata,
                q.answer_cn, q.answer_en, q.explanation_cn, q.explanation_en,
                q.knowledge_point_id, q.grade_id, q.subject_id
         FROM user_question_feedback f
         LEFT JOIN questions q ON q.id = f.question_id
         WHERE f.id = ANY($1::int[])
           AND f.status NOT IN ('applied', 'dismissed')`,
        [ids]
    );

    return (r.rows || []).map((row) => ({
        feedback_id: Number(row.feedback_id),
        question_id: row.question_id != null ? Number(row.question_id) : null,
        category: row.category || 'other',
        comment: row.comment || '',
        given_answer: row.given_answer || '',
        question: row.q_id == null ? null : {
            id: Number(row.q_id),
            content_cn: row.content_cn,
            content_en: row.content_en,
            options: row.options,
            metadata: row.metadata,
            answer_cn: row.answer_cn,
            answer_en: row.answer_en,
            explanation_cn: row.explanation_cn,
            explanation_en: row.explanation_en,
            knowledge_point_id: row.knowledge_point_id,
            grade_id: row.grade_id,
            subject_id: row.subject_id,
        },
    })).filter((item) => item.question);
}

async function applyAgentsTriageResults(pool, items) {
    const out = [];
    for (const row of (items || [])) {
        const id = Number(row.feedback_id);
        if (!Number.isInteger(id)) continue;
        const status = String(row.status || 'acknowledged');
        const category = String(row.category || 'other').slice(0, 64);
        const proposed = row.proposed_fix && typeof row.proposed_fix === 'object'
            ? row.proposed_fix
            : { reason: 'agents_empty' };
        const questionId = row.question_id != null ? Number(row.question_id) : null;

        if (status === 'applied' && row.apply !== false && questionId) {
            const hasCae = proposed.content_cn || proposed.content_en
                || proposed.answer_cn || proposed.answer_en
                || proposed.explanation_cn || proposed.explanation_en;
            if (hasCae) {
                await applyFixWithSnapshot(pool, id, questionId, proposed);
                await pool.query(
                    `UPDATE user_question_feedback
                     SET status = 'applied',
                         category = $2,
                         proposed_fix = $3::jsonb,
                         applied_at = NOW()
                     WHERE id = $1`,
                    [id, category, JSON.stringify(proposed)]
                );
                out.push({ ok: true, id, status: 'applied', category, proposed });
                continue;
            }
        }

        if (status === 'dismissed') {
            await pool.query(
                `UPDATE user_question_feedback
                 SET status = 'dismissed',
                     category = $2,
                     proposed_fix = $3::jsonb
                 WHERE id = $1`,
                [id, category, JSON.stringify(proposed)]
            );
            out.push({ ok: true, id, status: 'dismissed', category });
            continue;
        }

        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'acknowledged',
                 category = $2,
                 proposed_fix = $3::jsonb
             WHERE id = $1`,
            [id, category, JSON.stringify(proposed)]
        );
        out.push({ ok: true, id, status: 'acknowledged', category, proposed });
    }
    return out;
}

/**
 * Local Express triage (fallback when agents off/unreachable).
 */
async function triageUserFeedbackLocally(pool, item, deps = {}) {
    const id = Number(item.feedback_id);
    const feedback = {
        comment: item.comment,
        category: item.category,
        given_answer: item.given_answer,
    };
    const question = item.question;
    if (!question) {
        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'dismissed',
                 proposed_fix = $2::jsonb,
                 category = COALESCE(category, 'other')
             WHERE id = $1`,
            [id, JSON.stringify({ reason: 'question_missing', confidence: 1 })]
        );
        return { ok: true, status: 'dismissed', reason: 'question_missing', source: 'express' };
    }

    const autoApply = deps.autoApply !== undefined ? Boolean(deps.autoApply) : AUTO_APPLY;
    const given = String(feedback.given_answer || '').trim();
    const bankMatchesGiven = given && (
        answersMatch(given, question.answer_cn) || answersMatch(given, question.answer_en)
    );

    // Bank already equals the reported "given" answer — do not ask the LLM (it often contradicts itself).
    if (bankMatchesGiven) {
        const clean = {
            answer_cn: question.answer_cn || given,
            answer_en: question.answer_en || given,
            explanation_cn: question.explanation_cn || null,
            explanation_en: question.explanation_en || null,
            reason: 'Bank answer already matches the given answer. No change needed.',
            confidence: 1,
            source: 'already_correct',
        };
        if (autoApply) {
            await pool.query(
                `UPDATE user_question_feedback
                 SET status = 'dismissed',
                     category = 'not_a_bug',
                     proposed_fix = $2::jsonb
                 WHERE id = $1`,
                [id, JSON.stringify({ ...clean, dismiss: true })]
            );
            return { ok: true, status: 'dismissed', category: 'not_a_bug', source: 'express' };
        }
        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'acknowledged',
                 category = 'not_a_bug',
                 proposed_fix = $2::jsonb
             WHERE id = $1`,
            [id, JSON.stringify(clean)]
        );
        return { ok: true, status: 'acknowledged', category: 'not_a_bug', proposed: clean, source: 'express' };
    }

    // Prefer deterministic math path first
    const expected = computeMathResult(parseMetadata(question.metadata));
    let proposed = null;
    let category = feedback.category || 'other';
    let dismiss = false;
    let llm = null;

    if (expected) {
        const storedOk =
            answersMatch(question.answer_cn, expected) || answersMatch(question.answer_en, expected);
        // A computed value outside the options cannot be the bank answer; leave the call to the LLM.
        const inOptions = !question.options || Boolean(findMatchingOption(question.options, expected));
        if (!storedOk && inOptions) {
            proposed = buildMathProposedFix(question, expected);
            category = 'wrong_answer';
        }
    }

    try {
        llm = await llmProposeFix({
            aiClient: deps.aiClient || null,
            createChatCompletionJson: deps.createChatCompletionJson,
            question,
            feedback,
        });
    } catch (err) {
        console.error('[user-feedback-triage] llm failed:', err && err.message ? err.message : err);
        llm = null;
    }

    if (llm && typeof llm === 'object') {
        if (llm.category) category = String(llm.category).slice(0, 64);
        if (llm.dismiss === true) dismiss = true;
        const shortReason = llm.reason != null
            ? String(llm.reason).replace(/\s+/g, ' ').trim().slice(0, 240)
            : null;
        if (!proposed && llm.proposed_fix && typeof llm.proposed_fix === 'object') {
            proposed = {
                ...llm.proposed_fix,
                reason: shortReason,
                confidence: llm.confidence != null ? Number(llm.confidence) : null,
                source: 'llm',
            };
        } else if (proposed && llm.proposed_fix) {
            const pf = llm.proposed_fix;
            if (pf.content_cn) proposed.content_cn = pf.content_cn;
            if (pf.content_en) proposed.content_en = pf.content_en;
            if (pf.explanation_cn) proposed.explanation_cn = pf.explanation_cn;
            if (pf.explanation_en) proposed.explanation_en = pf.explanation_en;
            if (shortReason) proposed.reason = shortReason;
            if (llm.confidence != null && proposed.confidence == null) {
                proposed.confidence = Number(llm.confidence);
            }
            proposed.source = proposed.source || 'math_verify+llm';
        } else if (!proposed && shortReason) {
            proposed = { reason: shortReason, confidence: llm.confidence, source: 'llm' };
        }
    }

    // A broken question (no single correct option) needs a human to retire it, so keep it pending.
    if (category === 'wrong_question' && !hasCaeChange(question, proposed)) dismiss = false;

    if (dismiss || category === 'not_a_bug' || category === 'too_hard' || category === 'too_easy') {
        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'dismissed',
                 category = $2,
                 proposed_fix = $3::jsonb
             WHERE id = $1`,
            [id, category, JSON.stringify(proposed || { reason: llm && llm.reason, dismiss: true })]
        );
        return { ok: true, status: 'dismissed', category, source: 'express' };
    }

    const mathApplicable = expected && canAutoApplyMath(question, proposed);
    const llmConfidence = proposed && proposed.confidence != null
        ? Number(proposed.confidence)
        : (llm && llm.confidence != null ? Number(llm.confidence) : null);
    // Human re-analyze can force autoApply=false so the row stays acknowledged for Accept.
    const llmApplicable = autoApply && canAutoApplyLlm(question, proposed, llmConfidence);
    const shouldApply = autoApply && proposed && (mathApplicable || llmApplicable)
        && (proposed.content_cn || proposed.content_en
            || proposed.answer_cn || proposed.answer_en
            || proposed.explanation_cn || proposed.explanation_en);

    if (shouldApply) {
        if (expected && mathApplicable) {
            const zhList = question.options && question.options.zh;
            const enList = question.options && question.options.en;
            if (Array.isArray(zhList)) {
                const z = zhList.find((t) => answersMatch(t, expected));
                if (z) proposed.answer_cn = z;
            }
            if (Array.isArray(enList)) {
                const e = enList.find((t) => answersMatch(t, expected));
                if (e) proposed.answer_en = e;
            }
            if (!proposed.answer_cn || !proposed.answer_en) {
                const opt = findMatchingOption(question.options, expected);
                if (opt) {
                    proposed.answer_cn = proposed.answer_cn || opt;
                    proposed.answer_en = proposed.answer_en || opt;
                }
            }
        }

        if (proposed.answer_cn) {
            const z = findMatchingOption(
                (question.options && question.options.zh) ? { zh: question.options.zh } : question.options,
                proposed.answer_cn
            );
            if (z) proposed.answer_cn = z;
        }
        if (proposed.answer_en) {
            const e = findMatchingOption(
                (question.options && question.options.en) ? { en: question.options.en } : question.options,
                proposed.answer_en
            );
            if (e) proposed.answer_en = e;
        }

        await applyFixWithSnapshot(pool, id, question.id, proposed);
        await pool.query(
            `UPDATE user_question_feedback
             SET status = 'applied',
                 category = $2,
                 proposed_fix = $3::jsonb,
                 applied_at = NOW()
             WHERE id = $1`,
            [id, category, JSON.stringify({
                ...proposed,
                auto_applicable: true,
                apply_via: mathApplicable ? 'math_or_llm' : 'llm',
                confidence: llmConfidence,
            })]
        );
        console.log('[user-feedback-triage] applied', {
            feedback_id: id,
            question_id: question.id,
            category,
            via: mathApplicable ? 'math' : 'llm',
            confidence: llmConfidence,
            source: 'express',
        });
        return { ok: true, status: 'applied', category, proposed, source: 'express' };
    }

    await pool.query(
        `UPDATE user_question_feedback
         SET status = 'acknowledged',
             category = $2,
             proposed_fix = $3::jsonb
         WHERE id = $1`,
        [id, category, JSON.stringify(proposed || { reason: 'needs_human_review' })]
    );
    return { ok: true, status: 'acknowledged', category, proposed, source: 'express' };
}

function queueUserFeedbackTriage(opts) {
    const { pool, feedbackId, aiClient, createChatCompletionJson } = opts || {};
    if (!pool || feedbackId == null) return;

    triageChain = triageChain
        .then(() => triageUserFeedbackById(pool, feedbackId, { aiClient, createChatCompletionJson }))
        .catch((err) => {
            console.error('[user-feedback-triage] queue failed:', err && err.message ? err.message : err);
        });
}

/**
 * Batch triage open/acknowledged rows — one agents call when enabled.
 */
async function triageOpenUserFeedback(pool, deps = {}, { limit = 50, includeAcknowledged = false } = {}) {
    const lim = Math.max(1, Math.min(200, Number(limit) || 50));
    const statuses = includeAcknowledged ? ['open', 'acknowledged'] : ['open'];
    const r = await pool.query(
        `SELECT id FROM user_question_feedback
         WHERE status = ANY($1::text[])
         ORDER BY created_at ASC
         LIMIT $2`,
        [statuses, lim]
    );
    const ids = (r.rows || []).map((row) => Number(row.id)).filter(Number.isInteger);
    if (!ids.length) return [];

    // Prefer a single agents batch (chunks of 20)
    try {
        const { isAgentsFeedbackTriageEnabled, runAgentsFeedbackTriage } = require('./agentClient');
        if (isAgentsFeedbackTriageEnabled()) {
            const all = [];
            for (let i = 0; i < ids.length; i += 20) {
                const chunk = ids.slice(i, i + 20);
                const loaded = await loadFeedbackItemsForTriage(pool, chunk);
                if (!loaded.length) continue;
                const pending = [];
                for (const item of loaded) {
                    // eslint-disable-next-line no-await-in-loop
                    const handled = await tryApplyIntegrity(pool, item);
                    if (handled) all.push(handled);
                    else pending.push(item);
                }
                if (!pending.length) continue;
                // eslint-disable-next-line no-await-in-loop
                const agentsResult = await runAgentsFeedbackTriage({
                    items: pending,
                    autoApply: AUTO_APPLY,
                    minConfidence: APPLY_MIN_CONFIDENCE,
                    meta: { source: 'express_batch', chunk_start: i },
                });
                if (agentsResult && Array.isArray(agentsResult.items)) {
                    // eslint-disable-next-line no-await-in-loop
                    const applied = await applyAgentsTriageResults(pool, agentsResult.items);
                    all.push(...applied.map((x) => ({
                        ...x,
                        source: 'agents-service',
                        batch_id: agentsResult.batch_id,
                    })));
                }
            }
            if (all.length) return all;
        }
    } catch (err) {
        console.error(
            '[user-feedback-triage] agents batch failed, falling back:',
            err && err.message ? err.message : err
        );
    }

    const results = [];
    for (const id of ids) {
        // eslint-disable-next-line no-await-in-loop
        results.push(await triageUserFeedbackById(pool, id, deps));
    }
    return results;
}

/**
 * Batch triage for a set of user ids (review UI / API).
 */
async function triageUserFeedbackBatch(pool, deps = {}, {
    userIds,
    status = 'open,acknowledged',
    limit = 20,
} = {}) {
    const ids = (Array.isArray(userIds) ? userIds : [])
        .map((x) => Number(x))
        .filter(Number.isInteger);
    if (!pool || !ids.length) return { items: [], results: [] };

    const lim = Math.max(1, Math.min(20, Number(limit) || 20));
    const statuses = String(status || 'open,acknowledged')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    const r = await pool.query(
        `SELECT id FROM user_question_feedback
         WHERE user_id = ANY($1::int[])
           AND status = ANY($2::text[])
         ORDER BY created_at ASC
         LIMIT $3`,
        [ids, statuses.length ? statuses : ['open', 'acknowledged'], lim]
    );
    const feedbackIds = (r.rows || []).map((row) => Number(row.id)).filter(Number.isInteger);
    if (!feedbackIds.length) return { items: [], results: [] };

    const loaded = await loadFeedbackItemsForTriage(pool, feedbackIds);
    if (!loaded.length) return { items: [], results: [] };

    const pending = [];
    const integrityResults = [];
    for (const item of loaded) {
        // eslint-disable-next-line no-await-in-loop
        const handled = await tryApplyIntegrity(pool, item);
        if (handled) integrityResults.push(handled);
        else pending.push(item);
    }
    if (!pending.length) return { items: loaded, results: integrityResults };

    try {
        const { isAgentsFeedbackTriageEnabled, runAgentsFeedbackTriage } = require('./agentClient');
        if (isAgentsFeedbackTriageEnabled()) {
            const agentsResult = await runAgentsFeedbackTriage({
                items: pending,
                autoApply: AUTO_APPLY,
                minConfidence: APPLY_MIN_CONFIDENCE,
                meta: { source: 'express_user_batch' },
            });
            if (agentsResult && Array.isArray(agentsResult.items) && agentsResult.items.length) {
                const applied = await applyAgentsTriageResults(pool, agentsResult.items);
                return {
                    items: loaded,
                    results: integrityResults.concat(applied.map((x) => ({
                        ...x,
                        source: 'agents-service',
                        batch_id: agentsResult.batch_id,
                    }))),
                    batch_id: agentsResult.batch_id,
                };
            }
        }
    } catch (err) {
        console.error(
            '[user-feedback-triage] user batch agents failed:',
            err && err.message ? err.message : err
        );
    }

    const local = [];
    for (const item of pending) {
        // eslint-disable-next-line no-await-in-loop
        local.push(await triageUserFeedbackLocally(pool, item, deps));
    }
    return { items: loaded, results: integrityResults.concat(local) };
}

module.exports = {
    normalizeAnswerText,
    answersMatch,
    historyAnswerIsCorrect,
    rescoreHistoryForQuestion,
    computeMathResult,
    canAutoApplyMath,
    canAutoApplyLlm,
    proposedAnswersConsistentWithOptions,
    resolveGivenAnswerForOptions,
    hasCaeChange,
    buildMathProposedFix,
    applyProposedFix,
    applyFixWithSnapshot,
    triageUserFeedbackById,
    queueUserFeedbackTriage,
    triageOpenUserFeedback,
    triageUserFeedbackBatch,
    loadFeedbackItemsForTriage,
    applyAgentsTriageResults,
    decideUserFeedback,
    listUserFeedback,
    canRetireQuestions,
    retireQuestionForFeedback,
    unretireQuestionForFeedback,
    AUTO_APPLY,
    APPLY_MIN_CONFIDENCE,
};
