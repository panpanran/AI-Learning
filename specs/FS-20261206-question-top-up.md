# Feature Spec — Top up a short diagnostic until 5 questions

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261206-question-top-up |
| **PR** | — |
| **Title** | Ask only for the missing questions when a diagnostic set is short |
| **Feature Key** | Diagnostic, Agent |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-06: keep the spare ask; do not stop until 5 questions are filled |
| **Packages** | backend |
| **Created** | 2026-12-06 |
| **Ready** | 2026-12-06 (human ordered the code change in chat; agent did not set Ready) |
| **Implemented** | 2026-12-06 |

## 1. Intent

**Problem:** A diagnostic needs 5 questions. The first Gemini call still asks for 15 when avoid-metadata exists. The model stops on its own around 5000 tokens (`finish=STOP`), and the follow-up call asks for 15 again, so the student still gets 4.
**Outcome:** The first call still asks for the spare batch (missing + 10, or missing + 5 when there is nothing to avoid). After filtering, if the accepted set is still short of 5, the next call asks only for the gap, names a missing math fill-in as `grid_in`, and includes the questions already accepted. The set is returned when it reaches 5, or when the top-up attempts are used up.
**In scope:** Express diagnostic generation in `dbFirstSelectAndMaybeGenerateWithGpt` and the diagnostic fill loop.
**Out of scope:** Reducing the first spare ask. Lint rules. Prompt-only wording. The quality judge. Notification voice.

## 2. Context for agents (non-negotiables)

- Stack: Express (`backend/`).
- Secrets stay in `.env.local`.
- Do not invent curriculum policy. Math still uses the existing type plan: 4 multiple choice and 1 numeric fill-in when 5 questions are requested.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given 5 questions are missing and avoid-metadata is non-empty, when the ask size is planned, then the first ask is 15.
2. **AC-2** — Given 4 accepted questions, none of them a fill-in, and the set still needs 5 including 1 fill-in, when a top-up is planned, then it asks for 1 `grid_in` and does not add spare questions.
3. **AC-3** — Given the accepted set already covers the missing count, or this call is itself an exact top-up, when a further top-up is planned, then no extra call is planned.
4. **AC-4** — Given questions already accepted, when the top-up note is built, then it lists those questions and tells the model not to write them again.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Should a short first reply keep asking for 15 spares? | No. Human 2026-12-06: keep the first spare ask; later calls ask only for the gap. |

## 5. Agent-executable engineering instructions

### Approach

1. Keep `initialAskCount` as missing + 10 when avoid-metadata exists, otherwise missing + 5.
2. After the first reply is filtered, if the accepted count is still under the missing count, call the model up to 2 more times. Each call uses `nextTopUpSpec`: ask size equals the gap, and any missing `grid_in` is placed first.
3. The diagnostic fill loop, when it still needs questions, calls generation with `exactAsk` and the quota gap only, and passes questions already in hand. An exact call does not add another internal top-up.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/lib/questionTopUp.js` | Ask size, type plan, top-up note |
| `backend/index.js` | First ask unchanged; top-up loop after filter; `exactAsk` |
| `backend/routes/diagnostic.js` | Fill-loop retry asks for the quota gap only |
| `backend/test/questionTopUp.test.js` | AC-1–AC-4 |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Diagnostic generation | Student-facing target stays 5. A short set may take one or two extra model calls before it is returned. |

### Data model

- Tables / columns: `none`
- Migration / ensureTables: `none`
- Rollback: `n/a`

### Error / result shape

- A top-up model failure or unreadable JSON keeps the questions already accepted.
- If attempts run out below 5, the route still returns the questions already selected.

## 6. Quality constraints

- First spare padding is unchanged.
- Top-up attempts inside one generation call: 2. The existing fill loop remains the outer cap (`DIAGNOSTIC_FILL_ATTEMPTS`, default 3) and those retries are exact.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | `keeps the spare padding on the first ask` | pass |
| AC-2 | `asks for the missing fill-in and does not add spares` | pass |
| AC-3 | `does not plan another call when the set is full or the call is already exact` | pass |
| AC-4 | `names the questions already accepted` | pass |

## 8. Test plan

- Unit: `cd backend; npx vitest run test/questionTopUp.test.js`

## 9. Definition of Done

- [x] Human ordered this change in chat before coding (agent did not set Ready)
- [x] All ACs verified (§7)
- [x] **As-built** filled after implementation
- [x] Diff scoped to this FS
- [x] Status set to **Done**
- [x] No secrets in the diff

## 10. As-built (fill after code)

**What shipped:** `questionTopUp.js` plans the first ask and each exact follow-up. `dbFirstSelectAndMaybeGenerateWithGpt` still asks for spares on the first call, then up to two exact top-ups when the filtered set is short. The diagnostic fill loop retries with `exactAsk` and the quota gap, and sends the questions already in hand.
**How to run / verify:** `cd backend; npx vitest run test/questionTopUp.test.js`
**Known limits / deltas vs plan:** A top-up is another model call. The model can still return nothing usable; after the attempts, the short set is returned. The legacy diagnostic route uses the same generator flags.

## 11. Evidence notes (fill after code / PR)

- Commands run: `cd backend; npx vitest run test/questionTopUp.test.js`
- Output / CI link: 4 passed (2026-12-06).
- Review notes: Pushed on master with this commit.

## 12. Follow-ups (each needs its own FS later)

- None.
