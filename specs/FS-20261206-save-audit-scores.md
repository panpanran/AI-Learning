# Feature Spec — Save diagnostic scores without audit error logs

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261206-save-audit-scores |
| **PR** | — |
| **Title** | Save diagnostic scores without audit error logs |
| **Feature Key** | Feedback, Eval, Diagnostic |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-06: save the scores and stop the repeating error logs |
| **Packages** | backend |
| **Created** | 2026-12-06 |
| **Ready** | 2026-12-06 (human ordered the code change in chat; agent did not set Ready) |
| **Implemented** | 2026-12-06 |

## 1. Intent

**Problem:** After a diagnostic, Gemini scores are computed, then the audit log write throws `Converting circular structure to JSON` because the database pool is inside the record. The feedback rows are never inserted. The same run also logs `[langwatch] response_relevancy failed` because the stored LangWatch project key can only send traces.
**Outcome:** The Gemini judge scores are written to the audit log and to `diagnostic_runs` / `question_feedback`. Those two error lines do not print on a normal run.
**In scope:** Omit the database pool from the serialized audit record. Stop calling the LangWatch evaluation API with the ingestion-only key. Keep sending LangWatch traces for the local judge scores.
**Out of scope:** Creating a new LangWatch key. Changing question generation. Re-scoring old batches.

## 2. Context for agents (non-negotiables)

- Stack: Express + Neon (`backend/`).
- Secrets stay in `.env.local`; never commit API keys.
- The human declined a new LangWatch key. Do not require one for scores to save.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given an audit meta that includes a database pool with a live timer, when the record meta is built, then the pool is absent and `JSON.stringify` succeeds while `userId` remains.
2. **AC-2** — Given the stored LangWatch key cannot call evaluations, when a question is prepared for the LangWatch trace, then no request is sent to the LangWatch evaluation API and no error is logged.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Should a new LangWatch key be created so `response_relevancy` can be scored remotely? | No. Human, 2026-12-06. |

## 5. Agent-executable engineering instructions

### Approach

1. Copy audit meta for the log and the database insert, leaving out `pool`.
2. Keep passing the real pool only to `persistDiagnosticFeedback`.
3. Do not call `https://app.langwatch.ai/api/evaluations/.../evaluate`.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/lib/ragasAuditor.js` | Record meta without `pool` on both audit paths |
| `backend/lib/langwatchReporter.js` | Do not call the evaluation API |
| `backend/test/saveAuditScores.test.js` | AC-1 and AC-2 |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Audit log + `question_feedback` | Gemini judge scores persist |
| LangWatch trace | Still sent; no `response_relevancy` request |

### Data model

- Tables / columns: existing `diagnostic_runs`, `question_feedback`
- Migration / ensureTables: none
- Rollback: revert this change

### Error / result shape

- A normal audit no longer logs `[ragas] audit failed: Converting circular structure to JSON`.
- A normal audit no longer logs `[langwatch] response_relevancy failed`.

## 6. Quality constraints

- The student-facing diagnostic response stays non-blocking. Audit remains after the response.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | `audit record omits the database pool so the score log can be written` | pass |
| AC-2 | `does not call the LangWatch evaluation API` | pass |

## 8. Test plan

- Unit: `cd backend; npx vitest run test/saveAuditScores.test.js`

## 9. Definition of Done

- [x] FS was **Ready** before coding started (human ordered the slice in chat; agent did not set Ready)
- [x] All ACs verified (§7)
- [x] **As-built** filled after implementation
- [x] Diff scoped to this FS
- [x] Status set to **Done** (or Follow-ups listed)
- [x] No secrets in the diff

## 10. As-built (fill after code)

**What shipped:** Audit records keep user, grade, and subject, and leave out the database pool, so the score log and `question_feedback` insert can run. LangWatch traces still send the local Gemini scores. The evaluation API is not called.
**How to run / verify:** `cd backend; npx vitest run test/saveAuditScores.test.js` — 2 passed.
**Known limits / deltas vs plan:** `response_relevancy` is not scored. Gemini still scores KP alignment, explanation support, and distractor quality.

## 11. Evidence notes (fill after code / PR)

- Commands run: `cd backend; npx vitest run test/saveAuditScores.test.js` on 2026-12-06
- Output / CI link: vitest 2 passed, exit 0
- Review notes: pushed on master; no separate PR

## 12. Follow-ups (each needs its own FS later)

- `response_relevancy` is not scored while the LangWatch key remains ingestion-only. Local Gemini scores still cover KP alignment, explanation support, and distractor quality.
