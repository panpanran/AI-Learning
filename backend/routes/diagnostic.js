'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsPath = require('path');
const { buildRagasSamples } = require('../lib/ragasSamples');
const { queueRagasAudit } = require('../lib/ragasAuditor');
const { queueDiagnosticLangWatchEvaluations } = require('../lib/langwatchReporter');
const { loadFeedbackContextForPrompt } = require('../lib/feedbackStore');
const {
    buildKnowledgePointIdsPlan,
    ensureFigureCoverageInPlan,
    ensureVerticalAndAreaInPlan,
    shouldForceFigureCoverage,
} = require('../lib/knowledgePointPlanner');
const { ensureQuestionFigure, questionMissingRequiredVisual } = require('../lib/questionFigure');
const { isAgentsDiagnosticRunEnabled, runAgentsDiagnosticRun } = require('../lib/agentClient');
const { completeQuestionGeneration, geminiApiKey } = require('../lib/geminiGenerate');
const { claimGenerationRun } = require('../lib/generationProgress');
const { runBankFirstThenAgents } = require('../lib/diagnosticBankFirst');
const { parseKnowledgePointIds } = require('../lib/curriculumPlan');
const { continuationTypePlan } = require('../lib/questionTopUp');
const { dropMentalStrategyQuestions } = require('../lib/stemPolicy');
const { fillClosedRoundingGaps } = require('../lib/closedRounding');
const {
    buildQuestionTypePlan,
    countGridIn,
    classifyQuestionShape,
    orderByTypePlan,
    pickWithTypeQuota,
} = require('../lib/questionTypePlan');

function kpByIdMap(kpList) {
    const m = new Map();
    for (const kp of (Array.isArray(kpList) ? kpList : [])) {
        if (kp && kp.id != null) m.set(Number(kp.id), kp);
    }
    return m;
}

/** Attach/synthesize metadata.figure for column-± and area items (FS-20261119). */
function stampFiguresOnQuestions(questions, kpList) {
    const byId = kpByIdMap(kpList);
    return (Array.isArray(questions) ? questions : []).map((q) => {
        if (!q || typeof q !== 'object') return q;
        const kpId = q.knowledge_point_id != null ? Number(q.knowledge_point_id) : null;
        return ensureQuestionFigure(q, { kpRow: Number.isInteger(kpId) ? byId.get(kpId) : null });
    }).filter((q) => q && !questionMissingRequiredVisual(q));
}

/**
 * Append Ragas-compatible evaluation records to ragas/buffer.jsonl (non-blocking).
 * Called after the dedupe loop so questionsOut, knowledgePointsForPrompt and
 * useLang are all finalised.
 *
 * Each record:
 *   question     – question text in the active language
 *   answer       – correct answer
 *   contexts     – knowledge-point description used as RAG context for GPT
 *   ground_truth – explanation (best available ground truth)
 */
function logRagasSamples(questions, kpList, lang) {
    if (!Array.isArray(questions) || !questions.length) return;
    try {
        const bufferPath = fsPath.resolve(__dirname, '..', '..', 'ragas', 'buffer.jsonl');
        const lines = buildRagasSamples(questions, kpList, lang).map((row) => JSON.stringify(row));
        fs.appendFile(bufferPath, lines.join('\n') + '\n', (err) => {
            if (err) {
                console.error('[ragas] failed to append buffer.jsonl:', err.message || err);
                return;
            }
            console.log('[ragas] appended samples:', { count: lines.length, file: bufferPath });
        });
    } catch {
        // non-blocking — never let logging errors surface to the caller
    }
}

function reportDiagnosticQuality(questions, kpList, lang, meta, dbPool) {
    logRagasSamples(questions, kpList, lang);

    const auditMeta = {
        userId: meta && meta.userId,
        gradeId: meta && meta.gradeId,
        subjectId: meta && meta.subjectId,
        knowledgePointIdsPlan: meta && meta.knowledgePointIdsPlan,
        pool: dbPool || null,
    };

    // Layer A rules + answer_relevancy (Python) — async, uses OPENAI_API_KEY for LLM metric
    queueRagasAudit({ questions, kpList, lang, meta: auditMeta });

    // Optional LangWatch traces for the local judge scores. The stored key cannot call their evaluation API.
    queueDiagnosticLangWatchEvaluations({
        questions,
        kpList,
        lang,
        knowledgePointIdsPlan: auditMeta.knowledgePointIdsPlan,
        ...auditMeta,
    });
}

function registerDiagnosticRoutes({ app, deps }) {
    if (!app) throw new Error('registerDiagnosticRoutes: app is required');
    if (!deps) throw new Error('registerDiagnosticRoutes: deps is required');

    const {
        diagLog,
        jwt,
        JWT_SECRET,
        users,
        getUseDb,
        pool,
        resolveGradeSubject,
        parseGradeLevelLoose,
        getGradeGuidance,
        getUserIdsByUsername,
        getKnowledgePointScoresFromHistory,
        dbFirstSelectAndMaybeGenerateWithGpt,
        getPineconeQuestionDedupeConfig,
        getSimilarityThreshold,
        coerceEmbeddingArray,
        embedTextsOpenAI,
        buildMetadataEmbeddingText,
        buildQuestionDedupeEmbeddingText,
        cosineSimilarity,
        getPinecone,
        prompts,
        applyTemplateAll,
        getOpenAI,
        createChatCompletionJson,
        safeParseJsonObject,
        validateDiagnostic,
        updateGenerationProgress,
    } = deps;

    // Generate a diagnostic tailored to the student.
    app.post('/api/generate/diagnostic', async (req, res) => {
        const { token, grade, subject, grade_id, subject_id, lang, progress_id, curriculum_id, knowledge_point_ids } = req.body;
        let progressUserId = null;
        let curriculumResponse = null;
        let activeCurriculum = null;
        let userSelectedKnowledgePoints = false;
        const requestedKnowledgePointIds = parseKnowledgePointIds(knowledge_point_ids);
        const setProgress = (stage, percent, message, error = null, model = undefined) => {
            if (typeof updateGenerationProgress !== 'function' || progressUserId == null) return;
            const patch = { stage, percent, message, error };
            if (model) patch.model = model;
            updateGenerationProgress(progress_id, progressUserId, patch);
        };
        const sendJson = res.json.bind(res);
        const sendError = (status, body) => {
            if (status >= 500) {
                const detail = body && (body.error || body.detail) ? String(body.error || body.detail) : 'Question generation failed';
                setProgress('failed', 100, 'Question generation failed', detail);
            }
            return res.status(status).json(body);
        };
        res.json = (body) => {
            try {
                if (body && Array.isArray(body.questions) && curriculumResponse) {
                    body.curriculum = curriculumResponse;
                }
                if (body && Array.isArray(body.questions) && progress_id && progressUserId != null && typeof updateGenerationProgress === 'function') {
                    updateGenerationProgress(progress_id, progressUserId, {
                        stage: 'completed',
                        percent: 100,
                        message: 'Questions are ready',
                        result: body,
                    });
                }
            } catch { }
            return sendJson(body);
        };
        diagLog('[diagnostic] payload:', { ...req.body, token: token ? '<redacted>' : null });
        if (!token) {
            diagLog('[diagnostic] missing token');
            return res.status(400).json({ error: 'Token required' });
        }

        try {
            diagLog('[diagnostic] entered handler');
            if (process.env.NODE_ENV === 'test') diagLog('HANDLER GENERATE: app.locals.openai present:', !!req.app?.locals?.openai);

            let data;
            try {
                data = jwt.verify(token, JWT_SECRET);
                progressUserId = data.id;
                if (progress_id) {
                    const claim = claimGenerationRun(progress_id, progressUserId);
                    if (claim && claim.alreadyRunning) {
                        if (claim.job && claim.job.result) return res.json(claim.job.result);
                        if (claim.job && claim.job.stage === 'failed') {
                            return res.status(500).json({ error: claim.job.error || 'Question generation failed' });
                        }
                        return res.status(202).json({ pending: true, progress_id });
                    }
                }
                setProgress('planning', 10, 'Loading your learning profile');
                diagLog('[diagnostic] token valid, user:', data);
            } catch (e) {
                diagLog('[diagnostic] invalid token:', e && e.message ? e.message : e);
                return res.status(401).json({ error: 'Invalid token' });
            }

            const useDb = typeof getUseDb === 'function' ? !!getUseDb() : false;

            let user = users[data.id];
            if (useDb) {
                const r = await pool.query('SELECT * FROM users WHERE id=$1', [data.id]);
                user = r.rows[0];
            }
            diagLog('[diagnostic] user loaded:', user);
            if (!user) {
                diagLog('[diagnostic] user not found for id:', data.id);
                return res.status(404).json({ error: 'User not found' });
            }

            diagLog('[diagnostic] grade:', grade, 'subject:', subject, 'grade_id:', grade_id, 'subject_id:', subject_id);

            const numQuestions = 5;

            // Must have grade/subject or grade_id/subject_id
            if ((!grade || !subject) && (!grade_id || !subject_id)) {
                try {
                    console.warn('[diagnostic] 400 missing grade/subject', {
                        grade,
                        subject,
                        grade_id,
                        subject_id,
                        norm_grade_id: grade_id != null ? Number(grade_id) : null,
                        norm_subject_id: subject_id != null ? Number(subject_id) : null,
                        lang,
                        token: '<redacted>',
                    });
                } catch { }
                diagLog('[diagnostic] missing grade/subject and grade_id/subject_id');
                return res.status(400).json({ error: 'grade/subject (legacy) or grade_id/subject_id are required. Please select them in the frontend.' });
            }

            const resolved = await resolveGradeSubject({ grade, subject, grade_id, subject_id });
            const useGradeId = resolved.gradeId != null ? resolved.gradeId : (grade_id != null ? Number(grade_id) : null);
            const useSubjectId = resolved.subjectId != null ? resolved.subjectId : (subject_id != null ? Number(subject_id) : null);
            const gradeCode = resolved.gradeCode != null ? String(resolved.gradeCode) : (grade != null ? String(grade) : null);
            const subjectCode = resolved.subjectCode != null ? String(resolved.subjectCode) : (subject != null ? String(subject) : null);
            const gradeLevel = parseGradeLevelLoose(gradeCode || grade);

            let gradeSubjectId = null;
            if (useDb && useGradeId && useSubjectId) {
                try {
                    const r = await pool.query('SELECT id FROM grade_subjects WHERE grade_id=$1 AND subject_id=$2 LIMIT 1', [useGradeId, useSubjectId]);
                    gradeSubjectId = r.rows[0] ? r.rows[0].id : null;
                } catch {
                    gradeSubjectId = null;
                }
            }

            // Optional curriculum notes per grade+subject (editable in DB).
            let gradeSubjectNotes = '';
            if (useDb && gradeSubjectId) {
                try {
                    const r = await pool.query('SELECT description FROM grade_subjects WHERE id=$1 LIMIT 1', [gradeSubjectId]);
                    gradeSubjectNotes = (r.rows[0] && r.rows[0].description != null) ? String(r.rows[0].description) : '';
                } catch {
                    gradeSubjectNotes = '';
                }
            }

            // Language selection
            const useLang = lang === 'en' ? 'en' : 'zh';
            diagLog('[diagnostic] language selection:', useLang);
            diagLog('[diagnostic] reached selection logic, user:', user, 'grade_id:', useGradeId, 'subject_id:', useSubjectId, 'lang:', useLang);

            if (useDb && (!useGradeId || !useSubjectId)) {
                return res.status(400).json({ error: 'grade_id and subject_id are required (or provide legacy grade/subject that can be resolved to ids).' });
            }

            // Resolve display names for prompt/title
            let gradeNameZh = '';
            let gradeNameEn = '';
            let subjectNameZh = '';
            let subjectNameEn = '';
            if (useDb && useGradeId) {
                try {
                    const r = await pool.query('SELECT name_zh, name_en FROM grades WHERE id = $1', [useGradeId]);
                    gradeNameZh = (r.rows[0]?.name_zh || '') || '';
                    gradeNameEn = (r.rows[0]?.name_en || '') || '';
                } catch { }
            }
            if (useDb && useSubjectId) {
                try {
                    const r = await pool.query('SELECT name_zh, name_en FROM subjects WHERE id = $1', [useSubjectId]);
                    subjectNameZh = (r.rows[0]?.name_zh || '') || '';
                    subjectNameEn = (r.rows[0]?.name_en || '') || '';
                } catch { }
            }
            if ((!gradeNameZh || !gradeNameEn) && grade) {
                const g = String(grade);
                if (!gradeNameZh) gradeNameZh = g;
                if (!gradeNameEn) gradeNameEn = g;
            }
            if ((!subjectNameZh || !subjectNameEn) && subject) {
                const s = String(subject);
                if (!subjectNameZh) subjectNameZh = s;
                if (!subjectNameEn) subjectNameEn = s;
            }

            const gradeDisplayName = useLang === 'zh' ? gradeNameZh : gradeNameEn;
            const subjectDisplayName = useLang === 'zh' ? subjectNameZh : subjectNameEn;

            const lessonBilingual = {
                title_cn: `${gradeNameZh} ${subjectNameZh} 诊断测试`.trim() || '诊断测试',
                title_en: `${gradeNameEn} ${subjectNameEn} Diagnostic Test`.trim() || 'Diagnostic Test',
                explanation_cn: '请完成以下题目以评估学习水平。',
                explanation_en: 'Please complete these questions to assess your level.'
            };

            // Merge all DB user_ids under same username
            let studentUserIds = [user.id];
            if (useDb) {
                try {
                    const uname = user && user.username ? String(user.username) : null;
                    const ids = uname ? await getUserIdsByUsername(uname) : [];
                    if (Array.isArray(ids) && ids.length) studentUserIds = ids;
                } catch {
                    studentUserIds = [user.id];
                }
            }

            const requestedCurriculumId = curriculum_id != null && curriculum_id !== '' ? Number(curriculum_id) : null;
            if (requestedCurriculumId != null) {
                if (!Number.isInteger(requestedCurriculumId) || requestedCurriculumId <= 0) {
                    return res.status(400).json({ error: 'curriculum_id must be a textbook id.' });
                }
                if (!useDb) {
                    return res.status(400).json({ error: 'Textbook selection needs the question database.' });
                }
                const curriculumRow = await pool.query(
                    `SELECT c.id, c.code, c.name_zh, c.name_en, c.lesson_count
                     FROM curricula c
                     JOIN grades g ON g.code = c.grade_code
                     JOIN subjects s ON s.code = c.subject_code
                     WHERE c.id = $1
                       AND c.is_active = TRUE
                       AND g.id = $2
                       AND s.id = $3
                     LIMIT 1`,
                    [requestedCurriculumId, useGradeId, useSubjectId]
                );
                activeCurriculum = curriculumRow.rows[0] || null;
                if (!activeCurriculum) {
                    return res.status(400).json({ error: 'This textbook is not available for the selected grade and subject.' });
                }
            }

            let knowledgePointsForPrompt = [];
            let allowedKnowledgePointIds = new Set();
            if (useDb) {
                if (!gradeSubjectId) {
                    return res.status(400).json({ error: 'grade_subject_id not found for this grade_id + subject_id. Please seed grade_subjects first.' });
                }
                try {
                    const kpRes = await pool.query(
                        `SELECT id, name_cn, name_en, unit_name_cn, unit_name_en, description, difficulty_avg, sort_order
                         FROM knowledge_points
                         WHERE grade_subject_id=$1
                           AND (is_active IS NULL OR is_active = TRUE)
                           AND curriculum_id IS NOT DISTINCT FROM $2
                         ORDER BY sort_order NULLS LAST, id ASC`,
                        [gradeSubjectId, activeCurriculum ? Number(activeCurriculum.id) : null]
                    );
                    knowledgePointsForPrompt = kpRes.rows.map(r => ({
                        id: r.id,
                        name_cn: r.name_cn != null ? String(r.name_cn) : '',
                        name_en: r.name_en != null ? String(r.name_en) : '',
                        unit_name_cn: r.unit_name_cn != null ? String(r.unit_name_cn) : '',
                        unit_name_en: r.unit_name_en != null ? String(r.unit_name_en) : '',
                        description: r.description != null ? String(r.description) : '',
                        difficulty_avg: r.difficulty_avg != null ? Number(r.difficulty_avg) : null,
                        sort_order: r.sort_order != null ? Number(r.sort_order) : null
                    }));
                    allowedKnowledgePointIds = new Set(knowledgePointsForPrompt.map(k => k.id));
                } catch {
                    knowledgePointsForPrompt = [];
                    allowedKnowledgePointIds = new Set();
                }
                if (!knowledgePointsForPrompt.length) {
                    return res.status(400).json({
                        error: activeCurriculum
                            ? 'No lessons seeded for this textbook.'
                            : 'No knowledge points seeded for this grade+subject. Please seed knowledge_points first.',
                        grade_subject_id: gradeSubjectId
                    });
                }
                if (requestedKnowledgePointIds.length || activeCurriculum) {
                    const catalogCount = knowledgePointsForPrompt.length;
                    const allowed = new Set(knowledgePointsForPrompt.map((kp) => Number(kp.id)));
                    const picked = requestedKnowledgePointIds.filter((id) => allowed.has(id));
                    if (!picked.length) {
                        return res.status(400).json({
                            error: 'Select at least one knowledge point from this textbook.',
                        });
                    }
                    // The picks are only the pool. Planning inside that pool stays the same:
                    // unpracticed points first, more bank questions from weaker ones, feedback included.
                    const pickedSet = new Set(picked);
                    knowledgePointsForPrompt = knowledgePointsForPrompt.filter((kp) => pickedSet.has(Number(kp.id)));
                    allowedKnowledgePointIds = pickedSet;
                    userSelectedKnowledgePoints = true;
                    lessonBilingual.explanation_cn = `这套题只从你选的 ${picked.length} 个知识点里出，会优先没做过的，并多出以前比较弱的。`;
                    lessonBilingual.explanation_en = `These questions stay inside the ${picked.length} knowledge points you selected, preferring ones you have not practiced and giving more questions to ones you previously found harder.`;
                    if (activeCurriculum) {
                        curriculumResponse = {
                            id: Number(activeCurriculum.id),
                            code: activeCurriculum.code,
                            name_zh: activeCurriculum.name_zh,
                            name_en: activeCurriculum.name_en,
                            lesson_count: Number(activeCurriculum.lesson_count) || catalogCount,
                            selected_count: picked.length,
                            lesson: null,
                        };
                    }
                }
            } else {
                knowledgePointsForPrompt = [
                    { id: 1, name_cn: '基础概念', name_en: 'Basics', unit_name_cn: '单元1', unit_name_en: 'Unit 1', description: 'Basic definitions and simple facts.', difficulty_avg: 2, sort_order: 10 },
                    { id: 2, name_cn: '核心技能', name_en: 'Core Skills', unit_name_cn: '单元2', unit_name_en: 'Unit 2', description: 'Core methods and typical problem solving.', difficulty_avg: 3, sort_order: 20 }
                ];
                allowedKnowledgePointIds = new Set(knowledgePointsForPrompt.map(k => k.id));
            }

            const forceFigureCoverage = shouldForceFigureCoverage({
                subjectCode,
                gradeCode,
                gradeLevel,
            });
            const buildPlan = async (knowledgePoints, desiredCount) => {
                const plan = await buildKnowledgePointIdsPlan({
                    pool,
                    knowledgePoints,
                    desiredCount,
                    studentUserIds,
                    gradeId: useGradeId,
                    subjectId: useSubjectId,
                    useDb,
                });
                return ensureVerticalAndAreaInPlan(
                    ensureFigureCoverageInPlan(plan, knowledgePoints, { enabled: forceFigureCoverage }),
                    knowledgePoints,
                    { enabled: forceFigureCoverage }
                );
            };

            const knowledgePointIdsPlanForNumQuestions = await buildPlan(knowledgePointsForPrompt, numQuestions);
            const questionTypesPlan = buildQuestionTypePlan(numQuestions, subjectCode);
            const gridNeeded = countGridIn(questionTypesPlan);
            const packReady = (list) => Array.isArray(list)
                && list.length >= numQuestions
                && countGridIn(list) >= gridNeeded;
            setProgress('planning', 16, 'Planning knowledge point coverage');

            // Weak / focus KPs from history scores (same rule as Express DB-first).
            // Computed early so agents path can bank-first on preferred KPs (FS-20261122).
            let focusKnowledgePoints = [];
            if (useDb) {
                try {
                    const kpRows = await pool.query(
                        `SELECT DISTINCT q.knowledge_point_id
                         FROM history h
                         JOIN questions q
                           ON (q.id = h.question_id)
                         WHERE h.user_id = ANY($1::int[])
                           AND q.grade_id = $2
                           AND q.subject_id = $3
                           AND q.knowledge_point_id IS NOT NULL`,
                        [studentUserIds, useGradeId, useSubjectId]
                    );
                    const usedKnowledgePoints = (kpRows.rows || []).map(r => r.knowledge_point_id);
                    if (usedKnowledgePoints.length) {
                        const desiredKpCount = Math.max(1, Math.min(
                            Number(numQuestions) || 1,
                            knowledgePointsForPrompt.length || Number(numQuestions) || 1
                        ));
                        const stats = await getKnowledgePointScoresFromHistory({
                            userIds: studentUserIds,
                            gradeId: useGradeId,
                            subjectId: useSubjectId,
                            knowledgePointIds: usedKnowledgePoints,
                        });
                        stats.sort((a, b) => {
                            const sa = Number.isFinite(a.score) ? a.score : 0;
                            const sb = Number.isFinite(b.score) ? b.score : 0;
                            if (sa !== sb) return sa - sb;
                            if ((a.total || 0) !== (b.total || 0)) return (a.total || 0) - (b.total || 0);
                            return crypto.randomInt(0, 2) === 0 ? -1 : 1;
                        });
                        focusKnowledgePoints = stats
                            .map(x => Number(x.knowledge_point_id))
                            .filter((id) => Number.isInteger(id) && (!allowedKnowledgePointIds.size || allowedKnowledgePointIds.has(id)))
                            .slice(0, desiredKpCount);
                    }
                    diagLog('[diagnostic] focusKnowledgePoints (early) =', focusKnowledgePoints);
                } catch (e) {
                    focusKnowledgePoints = [];
                    diagLog('[diagnostic] early focusKnowledgePoints failed:', e && e.message ? e.message : e);
                }
            }
            if (userSelectedKnowledgePoints && !focusKnowledgePoints.length) {
                focusKnowledgePoints = [...new Set(
                    knowledgePointIdsPlanForNumQuestions.map(Number).filter((id) => Number.isInteger(id))
                )];
            }
            if (userSelectedKnowledgePoints) {
                const keep = new Set([
                    ...knowledgePointIdsPlanForNumQuestions.map(Number),
                    ...focusKnowledgePoints.map(Number),
                ].filter((id) => Number.isInteger(id)));
                const narrowed = knowledgePointsForPrompt.filter((kp) => keep.has(Number(kp.id)));
                if (narrowed.length) knowledgePointsForPrompt = narrowed;
                const planIds = [...new Set(knowledgePointIdsPlanForNumQuestions.map(Number).filter((id) => Number.isInteger(id)))];
                if (planIds.length === 1) {
                    const only = knowledgePointsForPrompt.find((kp) => Number(kp.id) === planIds[0]);
                    if (only) {
                        lessonBilingual.title_cn = only.name_cn || lessonBilingual.title_cn;
                        lessonBilingual.title_en = only.name_en || lessonBilingual.title_en;
                        if (curriculumResponse) {
                            curriculumResponse.lesson = {
                                id: Number(only.id),
                                name_cn: only.name_cn,
                                name_en: only.name_en,
                                unit_name_cn: only.unit_name_cn,
                                unit_name_en: only.unit_name_en,
                                sort_order: only.sort_order,
                            };
                        }
                    }
                }
            }

            const student_profile = {
                id: user.id,
                grade: gradeDisplayName,
                subject: subjectDisplayName,
                lang: useLang,
                grade_code: gradeCode,
                grade_level: gradeLevel,
                subject_code: subjectCode,
                grade_subject_notes: gradeSubjectNotes,
                focus_knowledge_points: focusKnowledgePoints,
            };
            const gradeGuidance = getGradeGuidance({ useLang, studentProfile: student_profile, gradeLevel, gradeCode, subjectCode });
            const feedbackKnowledgePointIds = [...new Set([
                ...(Array.isArray(knowledgePointIdsPlanForNumQuestions) ? knowledgePointIdsPlanForNumQuestions : []),
                ...focusKnowledgePoints,
            ].map(Number).filter((id) => Number.isInteger(id)))];
            const feedbackContext = await loadFeedbackContextForPrompt(pool, {
                gradeId: useGradeId,
                subjectId: useSubjectId,
                knowledgePointIds: feedbackKnowledgePointIds,
                lang: useLang,
            });

            const mapAgentsQuestions = (rawQuestions, planFromAgents) => {
                const fallbackKpId = knowledgePointsForPrompt[0] ? Number(knowledgePointsForPrompt[0].id) : 1;
                const plan = Array.isArray(planFromAgents) ? planFromAgents : knowledgePointIdsPlanForNumQuestions;
                return (Array.isArray(rawQuestions) ? rawQuestions : []).map((q, idx) => {
                    const out = q && typeof q === 'object' ? { ...q } : {};
                    const planned = plan[idx];
                    if (Number.isInteger(planned) && (!allowedKnowledgePointIds.size || allowedKnowledgePointIds.has(planned))) {
                        out.knowledge_point_id = planned;
                    } else {
                        const kpId = Number(out.knowledge_point_id);
                        if (!Number.isInteger(kpId) || (allowedKnowledgePointIds.size && !allowedKnowledgePointIds.has(kpId))) {
                            out.knowledge_point_id = fallbackKpId;
                        }
                    }
                    const shapeType = classifyQuestionShape(out) || (out.type === 'grid_in' ? 'grid_in' : 'mcq');
                    out.type = shapeType;
                    out.question_type = shapeType;
                    return out;
                });
            };

            const respondDiagnosticQuestions = (genQuestions, source, lessonExtra, kpPlan) => {
                const stamped = stampFiguresOnQuestions(genQuestions, knowledgePointsForPrompt);
                setProgress('evaluating', 94, 'Scheduling quality evaluation');
                reportDiagnosticQuality(stamped, knowledgePointsForPrompt, useLang, {
                    userId: user.id,
                    gradeId: useGradeId,
                    subjectId: useSubjectId,
                    knowledgePointIdsPlan: kpPlan || knowledgePointIdsPlanForNumQuestions,
                    gradeGuidance,
                }, pool);
                setProgress('completed', 100, 'Questions are ready');
                const lessonImages = (lessonExtra && lessonExtra.images) || [];
                if (useDb) {
                    return res.json({
                        generated: true,
                        source,
                        lesson: {
                            title: useLang === 'zh' ? lessonBilingual.title_cn : lessonBilingual.title_en,
                            explanation: useLang === 'zh' ? lessonBilingual.explanation_cn : lessonBilingual.explanation_en,
                            title_cn: lessonBilingual.title_cn,
                            title_en: lessonBilingual.title_en,
                            explanation_cn: lessonBilingual.explanation_cn,
                            explanation_en: lessonBilingual.explanation_en,
                            images: lessonImages,
                        },
                        questions: stamped.map(q => ({
                            id: q.id != null ? Number(q.id) : null,
                            type: q.type,
                            content_cn: q.content_cn,
                            content_en: q.content_en,
                            options_bilingual: q.options,
                            answer_cn: q.answer_cn,
                            answer_en: q.answer_en,
                            explanation_cn: q.explanation_cn,
                            explanation_en: q.explanation_en,
                            metadata: q.metadata || null,
                            content: useLang === 'zh' ? q.content_cn : q.content_en,
                            options: q.options ? (useLang === 'zh' ? q.options.zh : q.options.en) : [],
                            answer: useLang === 'zh' ? q.answer_cn : q.answer_en,
                            explanation: useLang === 'zh' ? q.explanation_cn : q.explanation_en,
                            knowledge_point_id: q.knowledge_point_id,
                        })),
                    });
                }
                return res.json({
                    generated: true,
                    source,
                    lesson: {
                        title: useLang === 'zh' ? lessonBilingual.title_cn : lessonBilingual.title_en,
                        explanation: useLang === 'zh' ? lessonBilingual.explanation_cn : lessonBilingual.explanation_en,
                        title_cn: lessonBilingual.title_cn,
                        title_en: lessonBilingual.title_en,
                        explanation_cn: lessonBilingual.explanation_cn,
                        explanation_en: lessonBilingual.explanation_en,
                        images: lessonImages,
                    },
                    questions: stamped,
                });
            };

            const selectedKpIds = knowledgePointsForPrompt
                .map((kp) => Number(kp && kp.id))
                .filter((id) => Number.isInteger(id));
            const practicedFocusIds = (focusKnowledgePoints || [])
                .map(Number)
                .filter((id) => selectedKpIds.includes(id));
            // Selected lessons include ones the student has never practiced.
            // Those still have unused bank questions and must be searched first.
            const bankKnowledgePointIds = userSelectedKnowledgePoints
                ? [
                    ...selectedKpIds.filter((id) => !practicedFocusIds.includes(id)),
                    ...practicedFocusIds,
                ]
                : (practicedFocusIds.length ? practicedFocusIds : null);

            // FS-20261122: Neon unused (focus/weak KPs) before agents AI.
            // FS-20261024: agents gen when flag on (shortfall or empty bank).
            if (isAgentsDiagnosticRunEnabled()) {
                try {
                    let bankHeld = [];
                    const bankFirst = await runBankFirstThenAgents({
                        numQuestions,
                        agentsEnabled: true,
                        fetchBankQuestions: async () => {
                            if (!useDb) return [];
                            setProgress('searching_db', 22, 'Checking the question bank');
                            const bankRes = await dbFirstSelectAndMaybeGenerateWithGpt({
                                numQuestions,
                                studentUserIds,
                                gradeId: useGradeId,
                                subjectId: useSubjectId,
                                knowledgePointId: null,
                                preferredKnowledgePointIds: bankKnowledgePointIds,
                                avoidMetadataKnowledgePointId: null,
                                skipGptGeneration: true,
                                promptCtx: {
                                    useLang,
                                    student_profile,
                                    knowledgePointsForPrompt,
                                    allowedKnowledgePointIds,
                                    buildKnowledgePointIdsPlan: buildPlan,
                                    max_tokens: 5000,
                                },
                                logFn: diagLog,
                                onProgress: ({ stage, percent, message, model }) => setProgress(stage, percent, message, null, model),
                            });
                            if (bankRes && bankRes.error) {
                                diagLog('[diagnostic] bank-first select error:', bankRes.error);
                                bankHeld = [];
                                return [];
                            }
                            bankHeld = (bankRes && bankRes.questionsOut) ? bankRes.questionsOut : [];
                            return bankHeld;
                        },
                        runAgents: async (askN) => {
                            setProgress('generating', 40, 'AI agents are generating questions');
                            // Align AI KP plan with bank preferred set so unanswered rows are reusable next time.
                            const focusSet = new Set(focusKnowledgePoints.map(Number));
                            const kpListForAgents = (focusSet.size
                                ? knowledgePointsForPrompt.filter((kp) => focusSet.has(Number(kp.id)))
                                : knowledgePointsForPrompt);
                            const agentsKpList = kpListForAgents.length ? kpListForAgents : knowledgePointsForPrompt;
                            const gridStill = Math.max(0, gridNeeded - countGridIn(bankHeld));
                            const agentsResult = await runAgentsDiagnosticRun({
                                numQuestions: askN,
                                kpList: agentsKpList,
                                lang: useLang,
                                studentProfile: student_profile,
                                studentUserIds,
                                gradeId: useGradeId,
                                subjectId: useSubjectId,
                                subjectCode,
                                gradeGuidance,
                                feedbackContext,
                                avoidMetadata: [],
                                persist: Boolean(useDb),
                                questionTypesPlan: continuationTypePlan(askN, Math.min(askN, gridStill)),
                            });
                            if (!agentsResult || !Array.isArray(agentsResult.questions) || !agentsResult.questions.length) {
                                return null;
                            }
                            const planFromAgents = Array.isArray(agentsResult.knowledge_point_ids_plan)
                                ? agentsResult.knowledge_point_ids_plan
                                : knowledgePointIdsPlanForNumQuestions;
                            return {
                                questions: mapAgentsQuestions(agentsResult.questions, planFromAgents),
                                lesson: agentsResult.lesson || {},
                                knowledge_point_ids_plan: planFromAgents,
                            };
                        },
                    });

                    if (bankFirst && Array.isArray(bankFirst.questions)) {
                        bankFirst.questions = dropMentalStrategyQuestions(bankFirst.questions);
                    }
                    if (bankFirst && Array.isArray(bankFirst.questions) && packReady(bankFirst.questions)) {
                        diagLog('[diagnostic] bank-first+agents source=', bankFirst.source,
                            'agentsCalled=', bankFirst.agentsCalled, 'askAgents=', bankFirst.askAgents);
                        return respondDiagnosticQuestions(
                            bankFirst.questions.slice(0, numQuestions),
                            bankFirst.source,
                            bankFirst.lesson || {},
                            bankFirst.knowledge_point_ids_plan
                        );
                    }
                    if (bankFirst && Array.isArray(bankFirst.questions) && bankFirst.questions.length) {
                        diagLog('[diagnostic] bank-first partial; falling back to Express; got=', bankFirst.questions.length);
                    }
                } catch (e) {
                    diagLog(
                        '[diagnostic] bank-first/agents run failed, falling back to Express path:',
                        e && e.message ? e.message : e
                    );
                }
            }

            diagLog('[diagnostic] branch selection, useDb:', useDb);
            if (!useDb) {
                diagLog('[diagnostic] in-memory mode');

                const sysTpl = (useLang === 'zh' && prompts && prompts.diagnostic.system_zh)
                    ? prompts.diagnostic.system_zh
                    : (prompts && prompts.diagnostic.system_en)
                        ? prompts.diagnostic.system_en
                        : 'You are a helpful tutoring assistant. Output strict JSON.';

                const userTpl = (useLang === 'zh' && prompts && prompts.diagnostic.user_zh)
                    ? prompts.diagnostic.user_zh
                    : (prompts && prompts.diagnostic.user_en)
                        ? prompts.diagnostic.user_en
                        : 'Generate a diagnostic test as JSON.';

                const userMessage = applyTemplateAll(userTpl, {
                    student_profile: JSON.stringify(student_profile),
                    num_questions: String(numQuestions),
                    retrieval_snippets: JSON.stringify([]),
                    knowledge_points: JSON.stringify(knowledgePointsForPrompt),
                    knowledge_point_ids_plan: JSON.stringify(knowledgePointIdsPlanForNumQuestions),
                    question_types_plan: JSON.stringify(questionTypesPlan),
                    avoid_metadata: JSON.stringify([]),
                    grade_guidance: gradeGuidance,
                    feedback_context: feedbackContext,
                });

                const aiClient = getOpenAI();
                if (!aiClient && !geminiApiKey()) {
                    diagLog('[diagnostic] OpenAI client not configured');
                    return sendError(503, { error: 'OpenAI not configured' });
                }

                const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
                diagLog('[diagnostic] calling question model', geminiApiKey() ? 'gemini-chain' : model);

                let completion;
                try {
                    setProgress('generating', 42, 'AI is generating questions');
                    completion = await completeQuestionGeneration({
                        aiClient,
                        createChatCompletionJson,
                        params: {
                            model,
                            temperature: Number(process.env.DIAG_GEN_TEMPERATURE) || 0.55,
                            messages: [
                                { role: 'system', content: sysTpl },
                                { role: 'user', content: userMessage }
                            ],
                            max_tokens: 5000
                        },
                        onModel: (modelName) => setProgress('generating', 42, 'AI is generating questions', null, modelName),
                    });
                } catch (e) {
                    console.error('[diagnostic] --- LOG H.MODEL ERROR:', e && e.stack ? e.stack : e);
                    const provider = geminiApiKey() ? 'Gemini' : 'OpenAI';
                    return sendError(500, { error: `${provider} API 调用失败`, detail: e && e.message ? e.message : e });
                }

                const text = completion.choices[0].message.content;
                diagLog('[diagnostic] OpenAI response received, length:', (text || '').length);

                const gen = safeParseJsonObject(text);
                if (!gen) {
                    diagLog('[diagnostic] failed to parse generated JSON');
                    return sendError(500, { error: 'Failed to parse generated JSON' });
                }
                setProgress('validating', 72, 'Validating generated questions');

                if (gen && Array.isArray(gen.questions)) {
                    gen.questions.forEach(q => {
                        if (!q || q.id === undefined) return;
                        const raw = q.id;
                        const asNum = (typeof raw === 'number') ? raw : Number(raw);
                        if (Number.isFinite(asNum) && String(raw).trim() !== '' && String(raw).trim() === String(asNum)) {
                            q.id = asNum;
                        } else {
                            q.id = String(raw);
                        }
                    });

                    const fallbackKpId = knowledgePointsForPrompt[0] ? Number(knowledgePointsForPrompt[0].id) : 1;
                    gen.questions.forEach((q, idx) => {
                        const planned = knowledgePointIdsPlanForNumQuestions[idx];
                        if (Number.isInteger(planned) && (!allowedKnowledgePointIds.size || allowedKnowledgePointIds.has(planned))) {
                            q.knowledge_point_id = planned;
                        } else {
                            const kpId = Number(q.knowledge_point_id);
                            if (!Number.isInteger(kpId) || (allowedKnowledgePointIds.size && !allowedKnowledgePointIds.has(kpId))) {
                                q.knowledge_point_id = fallbackKpId;
                            } else {
                                q.knowledge_point_id = kpId;
                            }
                        }
                        const shapeType = classifyQuestionShape(q) || 'mcq';
                        q.type = shapeType;
                        q.question_type = shapeType;
                    });
                    gen.questions = orderByTypePlan(gen.questions, questionTypesPlan);
                    gen.questions = stampFiguresOnQuestions(gen.questions, knowledgePointsForPrompt);
                }

                diagLog('[diagnostic] returning in-memory diagnostic result');
                setProgress('evaluating', 94, 'Scheduling quality evaluation');
                reportDiagnosticQuality(gen.questions, knowledgePointsForPrompt, useLang, {
                    userId: user.id,
                    gradeId: useGradeId,
                    subjectId: useSubjectId,
                    knowledgePointIdsPlan: knowledgePointIdsPlanForNumQuestions,
                }, pool);
                setProgress('completed', 100, 'Questions are ready');
                return res.json({
                    generated: true,
                    lesson: {
                        title: useLang === 'zh' ? lessonBilingual.title_cn : lessonBilingual.title_en,
                        explanation: useLang === 'zh' ? lessonBilingual.explanation_cn : lessonBilingual.explanation_en,
                        title_cn: lessonBilingual.title_cn,
                        title_en: lessonBilingual.title_en,
                        explanation_cn: lessonBilingual.explanation_cn,
                        explanation_en: lessonBilingual.explanation_en,
                        images: (gen.lesson && gen.lesson.images) || []
                    },
                    questions: gen.questions
                });
            }

            // DB-first selection pipeline (Express GPT fill when agents path did not return)
            diagLog('[diagnostic] DB mode: selection pipeline start');
            diagLog('[diagnostic] focusKnowledgePoints (reuse early) =', focusKnowledgePoints);

            const genRes = await dbFirstSelectAndMaybeGenerateWithGpt({
                numQuestions,
                studentUserIds,
                gradeId: useGradeId,
                subjectId: useSubjectId,
                knowledgePointId: null,
                preferredKnowledgePointIds: bankKnowledgePointIds,
                avoidMetadataKnowledgePointId: null,
                promptCtx: {
                    useLang,
                    student_profile,
                    knowledgePointsForPrompt,
                    allowedKnowledgePointIds,
                    buildKnowledgePointIdsPlan: buildPlan,
                    max_tokens: 5000,
                },
                logFn: diagLog,
                onProgress: ({ stage, percent, message, model }) => setProgress(stage, percent, message, null, model),
            });

            if (genRes && genRes.error) {
                return sendError(genRes.error.status, genRes.error.body);
            }

            let questionsOut = (genRes && genRes.questionsOut) ? genRes.questionsOut : [];
            let accepted = (genRes && genRes.generatedQuestions) ? genRes.generatedQuestions : [];
            const genLesson = (genRes && genRes.generatedLesson) ? genRes.generatedLesson : null;

            diagLog('[diagnostic] questionsOut.length after selection =', questionsOut.length);

            const gridTarget = countGridIn(questionTypesPlan);
            const typeOf = (q) => (q && (q.type || q.question_type) === 'grid_in' ? 'grid_in' : 'mcq');
            const quotaLeft = () => {
                const g = questionsOut.filter(q => typeOf(q) === 'grid_in').length;
                return { grid_in: gridTarget - g, mcq: (numQuestions - gridTarget) - (questionsOut.length - g) };
            };
            const usedHashes = new Set(questionsOut.map(q => q && q.content_options_hash).filter(Boolean));

            if (!packReady(questionsOut)) {
                diagLog('[diagnostic] still not enough after DB fetch; will insert GPT-generated questions');
                let returnPool = accepted;

                const baseQuestionDedupeCfg = getPineconeQuestionDedupeConfig();

                const clamp01 = (x) => {
                    const n = Number(x);
                    if (!Number.isFinite(n)) return null;
                    return Math.max(0, Math.min(0.999, n));
                };

                const maxFillAttempts = Math.max(1, Math.min(4, Number(process.env.DIAGNOSTIC_FILL_ATTEMPTS) || 3));
                let attempt = 0;

                const enableSemanticDedupe = process.env.SEMANTIC_DEDUPE === '1';
                const semanticThresholdBase = getSimilarityThreshold('SEMANTIC_DEDUPE_THRESHOLD', 0.92);

                let existingEmbeddings = [];
                if (enableSemanticDedupe) {
                    try {
                        const r = await pool.query(
                            `SELECT id, content_options_hash, embedding
                             FROM questions
                             WHERE grade_id = $1 AND subject_id = $2 AND embedding IS NOT NULL
                             ORDER BY created_at DESC NULLS LAST, id DESC
                             LIMIT 2000`,
                            [useGradeId, useSubjectId]
                        );
                        existingEmbeddings = (r.rows || []).map(row => ({
                            id: row.id != null ? Number(row.id) : null,
                            hash: row.content_options_hash != null ? String(row.content_options_hash) : null,
                            embedding: coerceEmbeddingArray(row.embedding)
                        })).filter(x => Array.isArray(x.embedding));
                    } catch {
                        existingEmbeddings = [];
                    }
                }

                if (enableSemanticDedupe && returnPool.length) {
                    try {
                        const embedTexts = [];
                        const embedIndexes = [];
                        for (let i = 0; i < returnPool.length; i++) {
                            const q = returnPool[i];
                            const existing = q ? coerceEmbeddingArray(q.embedding) : null;
                            if (existing) continue;
                            const t = q && q.metadata ? buildMetadataEmbeddingText(q.metadata) : '';
                            if (!t) continue;
                            embedIndexes.push(i);
                            embedTexts.push(t);
                        }
                        if (embedTexts.length) {
                            const vecs = await embedTextsOpenAI(embedTexts);
                            if (Array.isArray(vecs) && vecs.length === embedTexts.length) {
                                for (let j = 0; j < embedIndexes.length; j++) {
                                    returnPool[embedIndexes[j]].embedding = vecs[j];
                                }
                            }
                        }
                    } catch {
                        // ignore
                    }
                }

                const enableMetadataDedupeBase = true;
                const metadataThresholdBase = getSimilarityThreshold('METADATA_DEDUPE_THRESHOLD', 0.9);

                const pcForMetadata = (() => {
                    try {
                        const pc = getPinecone();
                        if (!pc || typeof pc.embedTexts !== 'function' || typeof pc.queryByVector !== 'function' || typeof pc.upsertVectors !== 'function') return null;
                        return pc;
                    } catch {
                        return null;
                    }
                })();

                const maybeRegenerate = async (needCount, relaxStep, gridNeed) => {
                    if (genRes && genRes.modelError) return;
                    try {
                        const relaxed = clamp01(Math.max(Number(baseQuestionDedupeCfg.threshold) || 0.9, 0.9) + (Number(relaxStep) || 0) * 0.04);
                        const regenRes = await dbFirstSelectAndMaybeGenerateWithGpt({
                            numQuestions: Math.max(1, Math.min(20, Number(needCount) || 1)),
                            gridInTarget: Math.max(0, Number(gridNeed) || 0),
                            exactAsk: true,
                            alreadyAccepted: [...(questionsOut || []), ...(returnPool || [])],
                            studentUserIds,
                            gradeId: useGradeId,
                            subjectId: useSubjectId,
                            knowledgePointId: null,
                            preferredKnowledgePointIds: bankKnowledgePointIds,
                            avoidMetadataKnowledgePointId: null,
                            dedupeCfgOverride: {
                                enabled: true,
                                threshold: (relaxed != null ? relaxed : 0.95),
                                topK: baseQuestionDedupeCfg.topK,
                            },
                            promptCtx: {
                                useLang,
                                student_profile: {
                                    id: user.id,
                                    grade: gradeDisplayName,
                                    subject: subjectDisplayName,
                                    lang: useLang,
                                    grade_code: gradeCode,
                                    grade_level: gradeLevel,
                                    subject_code: subjectCode,
                                    grade_subject_notes: gradeSubjectNotes,
                                    focus_knowledge_points: focusKnowledgePoints
                                },
                                knowledgePointsForPrompt,
                                allowedKnowledgePointIds,
                                buildKnowledgePointIdsPlan: buildPlan,
                                max_tokens: 5000,
                            },
                            logFn: diagLog,
                            onProgress: ({ stage, percent, message, model }) => setProgress(stage, percent, message, null, model),
                        });
                        const newAccepted = (regenRes && regenRes.generatedQuestions) ? regenRes.generatedQuestions : [];
                        if (Array.isArray(newAccepted) && newAccepted.length) {
                            accepted = accepted.concat(newAccepted);
                            returnPool = accepted;
                            diagLog('[diagnostic] regenerated candidates:', { added: newAccepted.length, total_pool: returnPool.length, relaxStep });
                        }
                    } catch (e) {
                        diagLog('[diagnostic] regeneration failed:', e && e.message ? e.message : String(e));
                    }
                };

                while (questionsOut.length < numQuestions && attempt < maxFillAttempts) {
                    setProgress('persisting', 82 + Math.min(10, attempt * 3), 'Saving unique questions');
                    const relaxStep = attempt;
                    const enableMetadataDedupe = enableMetadataDedupeBase && relaxStep < 2;
                    const enableSemanticDedupeThisAttempt = enableSemanticDedupe && relaxStep < 1;
                    const metadataThreshold = clamp01(Math.max(Number(metadataThresholdBase) || 0.9, 0.9) + relaxStep * 0.04) ?? 0.95;
                    const semanticThreshold = clamp01(Math.max(Number(semanticThresholdBase) || 0.92, 0.92) + relaxStep * 0.03) ?? 0.96;

                    // Last attempt drops the type quota so a short pool of one type cannot fail the whole diagnostic.
                    const strictQuota = true;
                    const left = quotaLeft();
                    const unused = (returnPool || []).filter(q => q && !usedHashes.has(q.content_options_hash));
                    const availGrid = unused.filter(q => typeOf(q) === 'grid_in').length;
                    const availMcq = unused.length - availGrid;
                    const poolShort = strictQuota
                        ? (availGrid < left.grid_in || availMcq < left.mcq)
                        : unused.length < (numQuestions - questionsOut.length);
                    if (poolShort) {
                        const gapGrid = Math.max(0, left.grid_in - availGrid);
                        const gapMcq = Math.max(0, left.mcq - availMcq);
                        const gap = strictQuota
                            ? (gapGrid + gapMcq)
                            : Math.max(0, (numQuestions - questionsOut.length) - unused.length);
                        await maybeRegenerate(Math.max(1, gap), relaxStep, strictQuota ? gapGrid : Math.max(0, left.grid_in));
                    }

                    const beforeLen = questionsOut.length;
                    for (const q of (returnPool || [])) {
                        if (questionsOut.length >= numQuestions) break;
                        if (!q || usedHashes.has(q.content_options_hash)) continue;
                        if (!dropMentalStrategyQuestions([q]).length) {
                            if (q.content_options_hash) usedHashes.add(q.content_options_hash);
                            continue;
                        }
                        if (strictQuota && quotaLeft()[typeOf(q)] <= 0) continue;

                        if (enableMetadataDedupe && pcForMetadata && q) {
                            try {
                                const metaText = buildQuestionDedupeEmbeddingText(q, {
                                    gradeId: useGradeId,
                                    subjectId: useSubjectId,
                                    knowledgePointId: q.knowledge_point_id || null,
                                });
                                if (metaText) {
                                    const v = ((await pcForMetadata.embedTexts([metaText], 'query')) || [])[0] || null;
                                    if (v && Array.isArray(v) && v.length) {
                                        const filter = {
                                            kind: { "$eq": "question_metadata" },
                                            grade_id: { "$eq": useGradeId },
                                            subject_id: { "$eq": useSubjectId },
                                        };
                                        const pq = await pcForMetadata.queryByVector(v, 3, filter);
                                        const matches = (pq && pq.matches) ? pq.matches : [];
                                        const best = matches.length ? Number(matches[0].score) : NaN;
                                        if (Number.isFinite(best) && best >= metadataThreshold) {
                                            diagLog('[diagnostic] metadata-dedupe skip (pinecone score):', { score: best, threshold: metadataThreshold, expression: q.metadata && q.metadata.expression });
                                            continue;
                                        }
                                    }
                                }
                            } catch (e) {
                                diagLog('[diagnostic] metadata-dedupe pinecone query failed:', e && e.message ? e.message : String(e));
                            }
                        }

                        if (enableSemanticDedupeThisAttempt && Array.isArray(q.embedding) && existingEmbeddings.length) {
                            let best = -1;
                            let bestId = null;
                            for (const ex of existingEmbeddings) {
                                const s = cosineSimilarity(q.embedding, ex.embedding);
                                if (s > best) {
                                    best = s;
                                    bestId = ex.id;
                                }
                            }
                            if (best >= semanticThreshold) {
                                diagLog('[diagnostic] semantic-dedupe skip (db similarity):', { similarity: best, existing_id: bestId });
                                continue;
                            }
                        }

                        let insertedId = null;
                        try {
                            const ins = await pool.query(
                                `INSERT INTO questions(content_cn, content_en, options, content_options_hash, metadata, embedding, answer_cn, answer_en, explanation_cn, explanation_en, knowledge_point_id, grade_id, subject_id, question_type)
                         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
                         ON CONFLICT (content_options_hash) DO UPDATE
                         SET content_cn = EXCLUDED.content_cn,
                             content_en = EXCLUDED.content_en,
                             options = EXCLUDED.options,
                             metadata = EXCLUDED.metadata,
                             embedding = EXCLUDED.embedding,
                             answer_cn = EXCLUDED.answer_cn,
                             answer_en = EXCLUDED.answer_en,
                             explanation_cn = EXCLUDED.explanation_cn,
                             explanation_en = EXCLUDED.explanation_en,
                             knowledge_point_id = EXCLUDED.knowledge_point_id,
                             grade_id = EXCLUDED.grade_id,
                             subject_id = EXCLUDED.subject_id,
                             question_type = EXCLUDED.question_type
                         WHERE questions.retired_at IS NULL
                         RETURNING id`,
                            [
                                q.content_cn,
                                q.content_en,
                                q.options == null ? null : JSON.stringify(q.options),
                                q.content_options_hash,
                                q.metadata ? JSON.stringify(q.metadata) : null,
                                Array.isArray(q.embedding) ? q.embedding : null,
                                q.answer_cn,
                                q.answer_en,
                                q.explanation_cn,
                                q.explanation_en,
                                q.knowledge_point_id || null,
                                useGradeId,
                                useSubjectId,
                                String(q.type || q.question_type || 'mcq').toLowerCase() === 'grid_in' ? 'grid_in' : 'mcq',
                            ]
                            );
                            insertedId = ins.rows[0] ? Number(ins.rows[0].id) : null;
                        } catch { }

                        if (!Number.isInteger(insertedId)) {
                            try {
                                const sel = await pool.query('SELECT id FROM questions WHERE content_options_hash=$1 AND retired_at IS NULL LIMIT 1', [q.content_options_hash]);
                                insertedId = sel.rows[0] ? Number(sel.rows[0].id) : null;
                            } catch {
                                insertedId = null;
                            }
                        }

                        if (!Number.isInteger(insertedId)) {
                            continue;
                        }

                        if (enableMetadataDedupe && pcForMetadata && Number.isInteger(insertedId) && q) {
                            try {
                                const metaText = buildQuestionDedupeEmbeddingText(q, {
                                    gradeId: useGradeId,
                                    subjectId: useSubjectId,
                                    knowledgePointId: q.knowledge_point_id || null,
                                });
                                if (metaText) {
                                    const v = ((await pcForMetadata.embedTexts([metaText], 'passage')) || [])[0] || null;
                                    if (v && Array.isArray(v) && v.length) {
                                        const md = {
                                            kind: 'question_metadata',
                                            question_id: insertedId,
                                            grade_id: useGradeId,
                                            subject_id: useSubjectId,
                                            knowledge_point_id: q.knowledge_point_id || null,
                                            expression: q.metadata && q.metadata.expression ? String(q.metadata.expression) : null,
                                            content_options_hash: q.content_options_hash || null,
                                        };
                                        await pcForMetadata.upsertVectors([{ id: `qmeta:${insertedId}`, values: v, metadata: md }]);
                                        diagLog('[diagnostic] pinecone upserted question_metadata:', { id: `qmeta:${insertedId}`, grade_id: useGradeId, subject_id: useSubjectId });
                                    }
                                }
                            } catch (e) {
                                diagLog('[diagnostic] pinecone upsert failed:', e && e.message ? e.message : String(e));
                            }
                        }

                        if (q.content_options_hash) usedHashes.add(q.content_options_hash);
                        questionsOut.push({
                            id: Number.isInteger(insertedId) ? insertedId : null,
                            type: typeOf(q),
                            content_cn: q.content_cn,
                            content_en: q.content_en,
                            options: q.options,
                            content_options_hash: q.content_options_hash,
                            metadata: q.metadata || null,
                            answer_cn: q.answer_cn,
                            answer_en: q.answer_en,
                            explanation_cn: q.explanation_cn,
                            explanation_en: q.explanation_en,
                            knowledge_point_id: q.knowledge_point_id
                        });
                    }

                    const addedThisAttempt = questionsOut.length - beforeLen;
                    diagLog('[diagnostic] fill attempt done:', {
                        attempt,
                        added: addedThisAttempt,
                        now: questionsOut.length,
                        need: numQuestions,
                        enableMetadataDedupe,
                        enableSemanticDedupe: enableSemanticDedupeThisAttempt,
                        metadataThreshold,
                        semanticThreshold,
                    });

                    attempt++;
                }

                questionsOut = dropMentalStrategyQuestions(questionsOut);
                const gridHave = countGridIn(questionsOut);
                const mcqHave = questionsOut.length - gridHave;
                const closed = fillClosedRoundingGaps({
                    knowledgePoints: knowledgePointsForPrompt,
                    gridGap: gridNeeded - gridHave,
                    mcqGap: (numQuestions - gridNeeded) - mcqHave,
                });
                for (const q of closed) {
                    let insertedId = null;
                    try {
                        const ins = await pool.query(
                            `INSERT INTO questions(content_cn, content_en, options, content_options_hash, metadata, answer_cn, answer_en, explanation_cn, explanation_en, knowledge_point_id, grade_id, subject_id, question_type)
                             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
                             ON CONFLICT (content_options_hash) DO UPDATE
                             SET question_type = EXCLUDED.question_type
                             WHERE questions.retired_at IS NULL
                             RETURNING id`,
                            [
                                q.content_cn,
                                q.content_en,
                                q.options == null ? null : JSON.stringify(q.options),
                                q.content_options_hash,
                                q.metadata ? JSON.stringify(q.metadata) : null,
                                q.answer_cn,
                                q.answer_en,
                                q.explanation_cn,
                                q.explanation_en,
                                q.knowledge_point_id || null,
                                useGradeId,
                                useSubjectId,
                                q.type,
                            ]
                        );
                        insertedId = ins.rows[0] ? Number(ins.rows[0].id) : null;
                    } catch { /* a duplicate hash still has a row */ }
                    if (!Number.isInteger(insertedId) && q.content_options_hash) {
                        try {
                            const sel = await pool.query(
                                'SELECT id FROM questions WHERE content_options_hash=$1 AND retired_at IS NULL LIMIT 1',
                                [q.content_options_hash]
                            );
                            insertedId = sel.rows[0] ? Number(sel.rows[0].id) : null;
                        } catch { insertedId = null; }
                    }
                    if (!Number.isInteger(insertedId)) continue;
                    questionsOut.push({ ...q, id: insertedId });
                }
                questionsOut = pickWithTypeQuota(questionsOut, numQuestions, gridNeeded);
                questionsOut = orderByTypePlan(questionsOut, questionTypesPlan);

                if (!packReady(questionsOut)) {
                    return sendError(500, {
                        error: 'Failed to generate enough unique questions',
                        requested: numQuestions,
                        returned: questionsOut.length,
                        grid_in: countGridIn(questionsOut),
                        grid_needed: gridNeeded,
                        hint: 'The set must contain 5 questions, including the planned fill-in questions.',
                    });
                }

                if (validateDiagnostic) {
                    const draft = {
                        lesson: genLesson || {
                            title: useLang === 'zh' ? '诊断测试' : 'Diagnostic Test',
                            explanation: useLang === 'zh' ? '请完成以下题目以评估学习水平。' : 'Please complete these questions to assess your level.',
                            images: []
                        },
                        questions: questionsOut
                    };
                    diagLog('[diagnostic] schema validate: draft.questions.length =', draft.questions ? draft.questions.length : 'undefined');
                    const isValid = validateDiagnostic(draft);
                    if (!isValid) {
                        console.error('Generated diagnostic failed schema validation:', validateDiagnostic.errors);
                        return sendError(500, { error: 'Generated diagnostic did not match required schema', details: validateDiagnostic.errors });
                    }
                }

                const lessonTitle = useLang === 'zh' ? lessonBilingual.title_cn : lessonBilingual.title_en;
                const lessonExplanation = useLang === 'zh' ? lessonBilingual.explanation_cn : lessonBilingual.explanation_en;

                questionsOut = stampFiguresOnQuestions(questionsOut, knowledgePointsForPrompt);
                setProgress('evaluating', 96, 'Scheduling quality evaluation');
                reportDiagnosticQuality(questionsOut, knowledgePointsForPrompt, useLang, {
                    userId: user.id,
                    gradeId: useGradeId,
                    subjectId: useSubjectId,
                    knowledgePointIdsPlan: knowledgePointIdsPlanForNumQuestions,
                }, pool);
                setProgress('completed', 100, 'Questions are ready');
                return res.json({
                    generated: true,
                    lesson: {
                        title: lessonTitle,
                        explanation: lessonExplanation,
                        title_cn: lessonBilingual.title_cn,
                        title_en: lessonBilingual.title_en,
                        explanation_cn: lessonBilingual.explanation_cn,
                        explanation_en: lessonBilingual.explanation_en,
                        images: (genLesson && genLesson.images) || []
                    },
                    questions: questionsOut.map(q => ({
                        id: q.id,
                        type: q.type,
                        content_cn: q.content_cn,
                        content_en: q.content_en,
                        options_bilingual: q.options,
                        answer_cn: q.answer_cn,
                        answer_en: q.answer_en,
                        explanation_cn: q.explanation_cn,
                        explanation_en: q.explanation_en,
                        metadata: q.metadata || null,
                        content: useLang === 'zh' ? q.content_cn : q.content_en,
                        options: q.options ? (useLang === 'zh' ? q.options.zh : q.options.en) : [],
                        answer: useLang === 'zh' ? q.answer_cn : q.answer_en,
                        explanation: useLang === 'zh' ? q.explanation_cn : q.explanation_en,
                        knowledge_point_id: q.knowledge_point_id
                    }))
                });
            }

            questionsOut = orderByTypePlan(questionsOut, questionTypesPlan);
            questionsOut = stampFiguresOnQuestions(questionsOut, knowledgePointsForPrompt);
            const lesson = {
                title: `${gradeDisplayName} ${subjectDisplayName} ${useLang === 'zh' ? '诊断测试' : 'Diagnostic Test'}`.trim(),
                explanation: useLang === 'zh' ? lessonBilingual.explanation_cn : lessonBilingual.explanation_en,
                title_cn: lessonBilingual.title_cn,
                title_en: lessonBilingual.title_en,
                explanation_cn: lessonBilingual.explanation_cn,
                explanation_en: lessonBilingual.explanation_en,
                images: []
            };

            setProgress('evaluating', 96, 'Scheduling quality evaluation');
            reportDiagnosticQuality(questionsOut, knowledgePointsForPrompt, useLang, {
                userId: user.id,
                gradeId: useGradeId,
                subjectId: useSubjectId,
                knowledgePointIdsPlan: knowledgePointIdsPlanForNumQuestions,
            }, pool);
            setProgress('completed', 100, 'Questions are ready');
            return res.json({
                generated: true,
                lesson,
                questions: questionsOut.map(q => ({
                    id: q.id,
                    type: q.type,
                    content_cn: q.content_cn,
                    content_en: q.content_en,
                    options_bilingual: q.options,
                    answer_cn: q.answer_cn,
                    answer_en: q.answer_en,
                    explanation_cn: q.explanation_cn,
                    explanation_en: q.explanation_en,
                    metadata: q.metadata || null,
                    content: useLang === 'zh' ? q.content_cn : q.content_en,
                    options: q.options ? (useLang === 'zh' ? q.options.zh : q.options.en) : [],
                    answer: useLang === 'zh' ? q.answer_cn : q.answer_en,
                    explanation: useLang === 'zh' ? q.explanation_cn : q.explanation_en,
                    knowledge_point_id: q.knowledge_point_id
                }))
            });

        } catch (e) {
            setProgress('failed', 100, 'Question generation failed', e && e.message ? e.message : String(e));
            return res.status(401).json({ error: 'Invalid token' });
        }
    });
}

module.exports = { registerDiagnosticRoutes, reportDiagnosticQuality };
