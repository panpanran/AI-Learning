# Feature Spec — Math grid-in (SAT-style numeric fill)

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261024-math-grid-in |
| **PR** | — |
| **Title** | Math diagnostic: 4 MCQ + 1 grid-in per 5 questions; deterministic numeric scoring |
| **Feature Key** | Diagnostic, Knowledge, UI, Agent, Eval |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-10-24 — SAT-style fill; Math only first; accept int/decimal/fraction/negative |
| **Packages** | frontend, backend, agents |
| **Created** | 2026-10-24 |
| **Ready** | 2026-10-24 (human:「按你说的开工」) |
| **Implemented** | 2026-10-24; fix 2026-10-30 (human:「开工，开始修复」) |

## Naming note

**`grid_in`** = College Board SAT name for *student-produced response*: no choices; student enters a number (integer, decimal, fraction, or negative). We use this type id in JSON/DB so it is not confused with open-ended essay “short answer.”

## 1. Intent

**Problem:** Diagnostics are MCQ-only. Math practice should include SAT-like numeric entry without AI grading cost.

**Outcome:** For **Math** (`subjects.code = 'math'`), each block of 5 questions includes **4 `mcq` + 1 `grid_in`**. Student types the final value only. Scoring is **deterministic** (no LLM). Other subjects unchanged (all mcq). Chinese/out-of-scope subjects never emit `grid_in` in this FS.

**In scope:**
- DB: `questions.question_type` (`mcq` \| `grid_in`), default `mcq`
- Schema / prompts / agents generator+rules: allow `grid_in` for Math; options empty/null
- Content hash for optionless items
- Type mix planner: ⌊N/5⌋ grid-in slots (for N=5 → exactly 1)
- Submit scoring: normalize integers, decimals, fractions (`a/b`), negatives; bilingual answer fields
- Frontend: controlled input for `grid_in`; Results/History display without options
- Math-only enablement gate by subject code

**Out of scope:**
- Non-math subjects (Science, English, Chinese, …)
- AI / fuzzy semantic grading
- Showing work / multi-step entry
- Mixed units with words (“3 apples”) as correct answers — answers must be pure numeric forms
- Changing default `AGENTS_DIAGNOSTIC_RUN`

## 2. Context for agents (non-negotiables)

- Stack: Vite React, Express + Neon, FastAPI agents.
- Seeded `knowledge_points` only; do not invent KP ids.
- No AI on the submit scoring path.
- Secrets in `.env.local`.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given Math diagnostic with `num_questions=5`, When generation completes, Then exactly **4** questions have `type`/`question_type` `mcq` and **1** has `grid_in`, and the grid-in item has no selectable options (null/empty).
2. **AC-2** — Given a non-Math subject generate, When generation completes, Then **zero** `grid_in` questions (all mcq).
3. **AC-3** — Given grid-in correct answer `1/2` (or equivalent stored form), When student submits `0.5` or `1/2` or `-3` matching the keyed answer after normalization, Then `history.correct` is true; wrong normalized value → false. **No OpenAI call** on that compare.
4. **AC-4** — Given accepted numeric forms (integer, decimal, proper/improper fraction, negative), When `normalizeGridInAnswer` runs, Then equivalent representations compare equal per the normalization rules in §5.
5. **AC-5** — Given a `grid_in` question in the exam UI, When the student types an answer, Then the value is held in React state (controlled) and included in `/api/submit/diagnostic` payload.
6. **AC-6** — Given Results/History for a grid-in item, When rendered, Then UI shows given vs correct text and does not require option lists.
7. **AC-7** (fix 2026-10-30) — Given generated or bank items in any order (after dedupe, re-rank, KP alignment, or refine), When the final Math 5-pack is assembled, Then each item's type comes from its own shape (4 bilingual options → `mcq`; no options + numeric answers → `grid_in`; else dropped), an `mcq` never loses its options, and the pack is 4 `mcq` + 1 `grid_in` with the grid-in in the last slot (other-type fallback only when one type is exhausted after retries).

## 4. Open questions

| # | Question | Answer |
|---|----------|--------|
| 1 | Type name | `grid_in` (explained to human 2026-10-24) |
| 2 | Subjects v1 | Math only |
| 3 | Numeric forms | int, decimal, fraction, negative |
| 4 | Fraction ≡ decimal? | **Yes** for Math (`1/2` ≡ `0.5`); exact rational compare within safe float/fraction rules |
| 5 | Mixed numbers `1 1/2`? | **Defer** — generator should emit improper/`a/b` or decimal only in v1 |

## 5. Agent-executable engineering instructions

### Normalization rules (submit)

Implement `normalizeGridInAnswer(raw) -> canonical` and `gridInAnswersEqual(a, b)`:

- Trim; full-width digits/signs → ASCII; remove spaces and thousands separators `,`
- Optional leading `+` stripped
- Fractions: `^\s*-?\d+\s*/\s*-?\d+\s*$` → reduce by GCD; reject denom 0
- Decimals / integers: parse as rational or exact decimal string
- Equality: compare as rationals when both parse; else case-sensitive normalized string fallback
- Do **not** strip units/words — if leftover non-numeric junk after parse attempt → not equal (student must enter pure number)

Store canonical answers from the model as clean strings (`"-3"`, `"0.25"`, `"3/4"`).

### Approach

1. Migration / `ensureTables`: add `question_type TEXT NOT NULL DEFAULT 'mcq'` + check constraint or app validation.
2. Update Ajv schema, Express eval rules, agents rules/generator/prompts for dual type.
3. `buildQuestionTypePlan(num, subjectCode)` → e.g. indices `{4}` for N=5 (0-based last slot) or random one slot per block of 5.
4. Wire plan into Express GPT prompts + agents `diagnostic_run` / generator.
5. Hash: if grid_in, hash `content_en|answer_en|grid_in`.
6. Submit path in `backend/index.js`: branch on type; mcq unchanged; grid_in uses equal helper.
7. Frontend: replace broken `short` stub with `grid_in` controlled input; `inputMode="decimal"` for Math.
8. Tests: pure unit tests for normalization + one generate contract test if feasible.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/index.js` | column ensure; submit score; `mapQuestionRow` type |
| `backend/lib/schemas/diagnostic.schema.js` | dual type |
| `backend/lib/diagnosticEvalRules.js` | rules by type |
| `backend/lib/prompts.js` | Math mix instructions |
| `backend/lib/knowledgePointPlanner.js` or new `questionTypePlan.js` | mix plan |
| `agents/app/prompts/diagnostic.py` | same |
| `agents/app/agents/generator.py` | normalize grid_in |
| `agents/app/evaluators/rules.py` | type-aware |
| `agents/app/orchestrators/diagnostic_run.py` | pass type plan |
| `frontend/src/App.tsx`, `Results.tsx`, History | UI |
| `backend/test/*` / `agents/tests/*` | normalize + mix |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Generate response question | `{ type: "mcq"\|"grid_in", options?: …, answer_cn, answer_en, … }` |
| Submit | unchanged body shape; server scores by type |
| UI | radio for mcq; text field for grid_in |

### Data model

- Tables: `questions.question_type TEXT NOT NULL DEFAULT 'mcq'`
- Migration / ensureTables: yes
- Rollback: column default keeps legacy rows as mcq

## 6. Quality constraints

- No LLM on submit score path.
- Generator must not invent essay answers for Math grid_in.
- Mix ratio exact for N multiple of 5; for other N use ⌊N/5⌋ grid-ins.

## 7. AC → verification map

| AC | Check | Result |
|----|-------|--------|
| AC-1 | `buildQuestionTypePlan(5,'math')` unit + gen stamp | pass (unit); live gen pending |
| AC-2 | `buildQuestionTypePlan(5,'chinese')` | pass |
| AC-3 | `gridInAnswersEqual` unit; submit wired to helper | pass (unit + code) |
| AC-4 | Unit matrix int/dec/frac/neg | pass |
| AC-5 | Controlled `grid_in` input in App.tsx | pass (code + build) |
| AC-6 | Results uses answer text (no options required) | pass (existing path) |
| AC-7 | `backend/test/questionTypePlan.test.js` (classify / quota / order); `agents/tests/test_question_type_plan.py`; `test_diagnostic_run_plan.py::test_math_mix_is_four_mcq_one_grid_even_when_grid_items_come_first`, `::test_refine_that_adds_choices_to_grid_in_is_discarded` | pass (unit); live re-test pending deploy |

## 8. Test plan

- Unit: normalization equality matrix
- Manual: Math G2/G3 generate → see 1 fill blank → submit equivalents

## 9. Definition of Done

- [ ] FS **Ready** (human) before coding  
- [ ] ACs verified  
- [ ] As-built + Evidence  
- [ ] Status Done  

## 10. As-built

**What shipped:**
- `questions.question_type` column; schema/rules/prompts/agents support `grid_in`
- Math type plan 4 mcq + 1 grid_in per 5; Express + agents stamp types
- `gridInAnswersEqual` on submit (int/decimal/fraction/negative, `1/2`≡`0.5`)
- Frontend controlled fill input + i18n placeholder

**How to verify:**
```powershell
cd backend; npm test -- --run test/gridInAnswer.test.js
cd agents; $env:PYTHONPATH=(Get-Location).Path; python -m pytest tests/test_question_type_plan.py -q
# Live: Math diagnostic N=5 → last item is fill blank
```

**Fix 2026-10-30 — "3 of 5 are fill-ins" (AC-7):**
- Root cause: types were stamped by **position** (`plan[idx]`) after dedupe / re-rank / KP alignment shifted items. Real grid-ins landing in slots 0–3 became `mcq` with null options (UI shows them as fill-ins); the MCQ landing in slot 4 had its options nulled. Same pattern in agents `diagnostic_run`, Express `dbFirstSelectAndMaybeGenerateWithGpt`, and route agents / in-memory paths.
- Type is now derived from shape everywhere (`classifyQuestionShape` in `backend/lib/questionTypePlan.js` and `agents/app/agents/question_type_plan.py`); the prompt type plan only steers generation. Items with unparseable choices are never classified as grid-in.
- Assembly by quota: agents `fill_type_slots` + one regenerate pass for empty slots' KP+type, then `fill_remaining_any_type`; Express bank pick `pickWithTypeQuota` (with explicit grid_in fetch), GPT asked for only the missing grid-in count (+1 spare), route fill loop respects quota (last attempt relaxed) and skips already-used hashes, final `orderByTypePlan`.
- Bank rows are classified by shape on read (`mapQuestionRow`), so a mislabeled row cannot render as a fill-in with an MCQ answer key.
- Agents refine output that changes an item's shape is discarded in favor of the pre-refine item.
- Data repair (Neon, human-approved 2026-10-30): relabeled `mcq`+null-options rows with numeric answers to `grid_in` — ids 3047, 3052, 3060, 3065, 3066, 3072; retired 3061, 3067 (`retired_reason` = choices stripped by position-based stamp). Post-check: 0 active `mcq` rows with null options.

**Known limits / deltas:**
- Live Math generate after the fix not run this session (needs deploy).
- If one type is still short after all fill attempts, the last attempt fills with the other type rather than failing the diagnostic.
- Express GPT/agents KP alignment by slot index is unchanged (pre-existing behavior).
- Mixed numbers `1 1/2` deferred.

## 11. Evidence

- `backend` vitest gridInAnswer: **4 passed**
- `agents` pytest type plan + prior tests: **11 passed**
- `frontend npm run build`: success
- Fix 2026-10-30: `cd backend; npx vitest run` → **4 files, 46 tests passed** (incl. `questionTypePlan.test.js` 7 passed); `node --check index.js` ok; route module loads. `cd agents; python -m pytest -q` → **17 passed**.
- Diagnosis 2026-10-30 (read-only Neon): user 2 sessions 10-29 showed rows 3065/3066 (`mcq`, options null) and 3067 (MCQ stem as `grid_in`) in one 5-pack.

## 12. Follow-ups

- ~~Prefer reserving one unused bank slot / force-generate grid_in when DB-first shortfall mix lacks it~~ done in fix 2026-10-30
- Enable grid_in for Science / English (deterministic only)
- Explicitly never for Chinese open response without AI budget
- Mixed numbers `1 1/2` if curriculum needs
