# Feature Spec — Remove the 5000-token question cap

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261206-question-output-ceiling |
| **PR** | — |
| **Title** | Let question generation use the Gemini output ceiling |
| **Feature Key** | Diagnostic, Agent |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-06: do not set the 5000 output limit |
| **Packages** | backend |
| **Created** | 2026-12-06 |
| **Ready** | 2026-12-06 (human ordered the code change in chat; agent did not set Ready) |
| **Implemented** | 2026-12-06 |

## 1. Intent

**Problem:** Question generation sends `maxOutputTokens=5000`. A 15-question reply from `gemini-3.5-flash-lite` stopped at 4996 tokens with `finish=MAX_TOKENS`, so the JSON was discarded.
**Outcome:** Gemini question generation may use the model output ceiling, 65536 tokens. The 5000 cap is not sent.
**In scope:** `completeQuestionGeneration` when `GEMINI_API_KEY` is set.
**Out of scope:** The quality judge's 800-token reply. Asking the model for fewer spare questions. Forcing a model that stops on its own to keep writing.

## 2. Context for agents (non-negotiables)

- Stack: Express (`backend/`).
- Secrets stay in `.env.local`.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given a question request that still says `max_tokens: 5000`, when Gemini generates it, then the API body sets `maxOutputTokens` to 65536.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | | |

## 5. Agent-executable engineering instructions

### Approach

Use 65536 inside `completeQuestionGeneration` for every Gemini question call.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/lib/geminiGenerate.js` | Question calls use 65536 |
| `backend/test/geminiGenerate.test.js` | AC-1 |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Gemini generateContent | `generationConfig.maxOutputTokens` is 65536 for questions |

### Data model

- Tables / columns: none
- Migration / ensureTables: none
- Rollback: restore the 5000 cap

### Error / result shape

- A reply can still end with `finish=STOP` before the requested question count is written. That is the model stopping, not this cap.

## 6. Quality constraints

- Each model still waits 60 seconds, then the chain moves on.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | `lets a question reply use the model output ceiling instead of 5000` | pass |

## 8. Test plan

- Unit: `cd backend; npx vitest run test/geminiGenerate.test.js`

## 9. Definition of Done

- [x] FS was **Ready** before coding started (human ordered the slice in chat; agent did not set Ready)
- [x] All ACs verified (§7)
- [x] **As-built** filled after implementation
- [x] Diff scoped to this FS
- [x] Status set to **Done**
- [x] No secrets in the diff

## 10. As-built (fill after code)

**What shipped:** Gemini question generation sends `maxOutputTokens=65536`, the published Flash output ceiling. A caller that still says `max_tokens: 5000` no longer caps the Gemini request.
**How to run / verify:** `cd backend; npx vitest run test/geminiGenerate.test.js` — 12 passed. The new test logged `maxOutputTokens=65536`.
**Known limits / deltas vs plan:** A model can still stop on its own with `finish=STOP` before 15 questions are written. The quality judge still uses 800 tokens.

## 11. Evidence notes (fill after code / PR)

- Commands run: `cd backend; npx vitest run test/geminiGenerate.test.js` on 2026-12-06
- Output / CI link: vitest 12 passed, exit 0
- Review notes: pushed on master; no separate PR

## 12. Follow-ups (each needs its own FS later)

- A model can still stop early with `finish=STOP` and return fewer than 5 accepted questions.
