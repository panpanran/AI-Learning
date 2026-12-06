# FS-20261205-background-gen-gemini-judge

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261205-background-gen-gemini-judge |
| **PR** | — |
| **Title** | Keep diagnostic generation running when the screen locks, and score quality with Gemini |
| **Feature Key** | Diagnostic, UI, Eval |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-05: screen lock restarts generation; stop using OpenAI for quality scoring |
| **Packages** | frontend, backend |
| **Created** | 2026-12-05 |
| **Ready** | — (human ordered this slice in chat; agent did not set Ready) |
| **Implemented** | 2026-12-05 |

## 1. Intent

**Problem:** A phone or tablet locks the screen during diagnostic generation. The browser suspends the page request, and when the screen wakes the page starts a new generation. Quality scoring still calls OpenAI and fails with no credits.
**Outcome:** The server finishes the generation that already started. When the screen wakes, the page reads that same run. Quality scoring uses the Gemini model chain when `GEMINI_API_KEY` is set.
**In scope:** Diagnostic progress result, one claim per progress id, page reattach, Gemini judge, skip the OpenAI Python Ragas script when the Gemini key is set.
**Out of scope:** Practice generation, feedback triage, and mistake analysis.

## 2. Context for agents (non-negotiables)

- Do not commit `GEMINI_API_KEY`.
- Without `GEMINI_API_KEY`, the judge keeps the existing OpenAI call so local tests still run.
- A second POST with the same progress id must not start a second model run.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given a progress id is already running, when diagnostic generation is requested again with that id, then the server does not start another run.
2. **AC-2** — Given generation finishes, when the progress job is read, then it includes the question payload.
3. **AC-3** — Given the page already stored a progress id and the screen wakes, when that job is still running or already has questions, then the page waits for or shows that job instead of creating a new one.
4. **AC-4** — Given `GEMINI_API_KEY` is set, when a diagnostic sample is judged, then the request goes to Gemini and OpenAI is not called.
5. **AC-5** — Given `GEMINI_API_KEY` is set, when the Ragas audit runs, then the OpenAI Python script is not started.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Should practice generation also survive screen lock? | Out of scope for this slice. Human report was the diagnostic page. |

## 5. Agent-executable engineering instructions

### Approach

Store the finished diagnostic on the in-memory progress job. Claim the job so a repeated request only observes it. The page keeps the progress id in sessionStorage and polls it, including when the document becomes visible. The judge uses `generateJsonWithGemini`.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/lib/generationProgress.js` | `result` and `claimGenerationRun` |
| `backend/routes/diagnostic.js` | Save the response on the job; refuse a second run |
| `frontend/src/generationProgress.ts` | Fetch and watch, including visibility |
| `frontend/src/App.tsx` | Reattach instead of starting over |
| `backend/lib/diagnosticEvalJudge.js` | Gemini scoring |
| `backend/lib/ragasAuditor.js` | Skip Python Ragas when Gemini is configured |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| `GET /api/generation-progress/:id` | Adds `result` when questions are ready |
| `POST /api/generate/diagnostic` | Same progress id while running returns 202 `{ pending: true }` or the saved questions |

### Data model

- Tables / columns: none
- Migration / ensureTables: none
- Rollback: revert this slice; generation again waits on the open page request

### Error / result shape

- A network failure while the server job is past `queued` keeps waiting on that job.
- A 500 stops the automatic restart.

## 6. Quality constraints

- Screen lock must not create another Gemini generation for the same progress id.
- Identical judge batches share one in-flight Gemini call for 10 minutes.

## 7. AC → verification map

| AC | Check | Result |
|----|-------|--------|
| AC-1 | `keeps one run when the same progress id is claimed twice` | pass |
| AC-2 | same test, saved `result.questions` | pass |
| AC-3 | `frontend/src/App.tsx` reattach path; `npm run build` passed. Screen-lock on a device was not exercised. | pass |
| AC-4 | `scores a sample with Gemini and does not call OpenAI` | pass |
| AC-5 | `ragasAuditor.js` skips `runPythonRagas` when `geminiApiKey()` is set | pass |

## 8. Test plan

- `cd backend; npm test`
- `cd frontend; npm run build`

## 9. Definition of Done

- [ ] FS was **Ready** before coding started (human ordered the slice in chat; agent did not set Ready)
- [x] All ACs verified (§7)
- [x] **As-built** filled after implementation
- [x] Diff scoped to this FS
- [x] Status set to **Done**
- [x] No secrets in the diff

## 10. As-built (fill after code)

**What shipped:** Diagnostic generation is claimed once per progress id and the finished questions are stored on that job. The page reattaches after a screen lock. Quality scoring uses Gemini. The OpenAI Python Ragas script is skipped when `GEMINI_API_KEY` is set.
**How to run / verify:** `cd backend; npm test` (11 files, 75 tests, exit 0). `cd frontend; npm run build` (exit 0).
**Known limits / deltas vs plan:** A real phone lock was not exercised. The job is in memory on one server process. Practice generation is unchanged.

## 11. Evidence notes

- Commands run: `cd backend; npm test` and `cd frontend; npm run build` on 2026-12-05
- Output / CI link: vitest 75 passed; vite build succeeded  

## 12. Follow-ups

- Practice generation still waits on the page request.
- The progress job lives in memory on one Render instance. A restart drops it.
