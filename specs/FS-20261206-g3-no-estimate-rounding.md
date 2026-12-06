# Feature Spec

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261206-g3-no-estimate-rounding |
| **PR** | — |
| **Title** | Grade 3 diagnostics do not ask estimation or rounding |
| **Feature Key** | Diagnostic, Knowledge |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-06: Grade 3 has no estimation or rounding |
| **Packages** | backend, agents |
| **Created** | 2026-12-06 |
| **Ready** | — (human stated the curriculum fact in chat; agent did not set Ready) |
| **Implemented** | 2026-12-06 |

## 1. Intent

**Problem:** Grade 3 diagnostics still served questions such as “Estimate the sum by rounding to the nearest hundred.” The child says Grade 3 does not study estimation or rounding. Three active knowledge points were named 比较排序与估算, and 76 unretired Grade 3 stems asked the student to estimate or round.
**Outcome:** Those stems are not served. Compare-and-order knowledge points stay, without “估算” in the name. Newly generated estimate or rounding stems are dropped.
**In scope:** Grade 3 math bank retirement; rename the three compare/order knowledge points; stem filter in backend and agents.
**Out of scope:** Other grades’ knowledge points. Comparison, ordering, and rotation questions. Rewriting already-saved non-estimate questions.

## 2. Context for agents (non-negotiables)

- Stack: Vite React (`frontend/`), Express + Neon (`backend/`), FastAPI agents (`agents/`).
- Seeded `knowledge_points` drive generation; do not invent KP ids in prompts.
- Secrets stay in `.env.local`; never commit API keys or student PII dumps.
- Security / PII / live question-bank auto-correction: humans decide.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given a stem that asks to estimate or round (English or 估算 / 四舍五入), or metadata context `estimation`, When the stem policy runs, Then the question is dropped.
2. **AC-2** — Given “Which number is the greatest…” or “rotated … around a point”, When the stem policy runs, Then the question is kept.
3. **AC-3** — Given Grade 3 math, When the retirement script runs, Then knowledge points 748, 754, and 760 are renamed to 比较与排序, and unretired estimate/rounding stems are retired.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Does any later grade keep estimation? | Left unchanged. This slice is Grade 3 only for the bank and the three knowledge-point names. The stem filter drops estimate/rounding stems on every grade because the existing prompt already forbids them. |

## 5. Agent-executable engineering instructions

### Approach

Drop estimate/rounding stems in `stemPolicy`. Rename the three Grade 3 knowledge points. Retire matching Grade 3 questions so the bank stops serving them.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/lib/stemPolicy.js` | Drop estimate/rounding stems and estimation metadata |
| `agents/app/workers/stem_policy.py` | Same rule |
| `backend/scripts/retire_g3_estimate_questions.js` | Rename KPs 748/754/760 and retire matching G3 questions |
| `backend/test/stemPolicy.test.js` | AC-1, AC-2 |
| `agents/tests/test_stem_policy.py` | AC-1, AC-2 |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Diagnostic question select | Rows with `retired_at` are already excluded. New generations that still write an estimate stem are dropped by the stem policy after this code is deployed. |

### Data model

- Tables / columns: `knowledge_points.name_cn/name_en/description`; `questions.retired_at`, `questions.retired_reason = 'g3-no-estimate-rounding'`
- Migration / ensureTables: none (columns already exist)
- Rollback: set `retired_at` and `retired_reason` back to null for that reason; rename the three knowledge points back to 比较排序与估算

### Error / result shape

- The script prints rename lines and `retired N`. A database error exits non-zero.

## 6. Quality constraints

- Do not treat the word “around” as rounding.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | `stemPolicy.test.js` “rejects estimate and rounding stems”; `test_stem_policy.py` | pass |
| AC-2 | same tests, comparison and rotation kept | pass |
| AC-3 | `node scripts/retire_g3_estimate_questions.js` then remaining-stem count | pass |

## 8. Test plan

- `cd backend; npx vitest run test/stemPolicy.test.js`
- `cd agents; python -m pytest tests/test_stem_policy.py -q`
- `cd backend; node scripts/retire_g3_estimate_questions.js`

## 9. Definition of Done

- [ ] FS was **Ready** before coding started
- [x] All ACs verified (§7)
- [x] **As-built** filled after implementation
- [x] Diff scoped to this FS
- [x] Status set to **Done** (or Follow-ups listed)
- [x] No secrets in the diff

## 10. As-built (fill after code)

**What shipped:** Stem policy drops estimate, rounding, nearest ten/hundred/thousand, 估算, and 四舍五入. Knowledge points 748, 754, and 760 are now 比较与排序. 76 Grade 3 questions were retired with reason `g3-no-estimate-rounding`.
**How to run / verify:** commands in §8 and §11.
**Known limits / deltas vs plan:** The bank change is live in the database. The stem-policy code is local until it is pushed, so a newly generated estimate stem can still be saved until that deploy. Compare-and-order questions stay.

## 11. Evidence notes (fill after code / PR)

- Commands run:
  - `cd backend; npx vitest run test/stemPolicy.test.js` — 2 passed
  - `cd agents; python -m pytest tests/test_stem_policy.py -q` — 1 passed
  - `cd backend; node scripts/retire_g3_estimate_questions.js` — renamed 748, 754, 760; retired 76
  - follow-up count of unretired G3 stems matching estimat/rounding/估算/四舍五入 — remaining 0
- Output / CI link: local, this session
- Review notes: human asked to push this slice on master. Voice and notification edits stay local.

## 12. Follow-ups (each needs its own FS later)

- Deploy the stem-policy change so a newly written estimate stem is dropped before it is saved.
