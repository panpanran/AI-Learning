# Feature Spec — Reduce estimation / mental-strategy math questions

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261121-reduce-estimation-mental |
| **PR** | — |
| **Title** | Soft-deactivate estimation KPs (G1–G6) and stop estimate stems on non-estimation skills |
| **Feature Key** | Knowledge, Diagnostic, Agent |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-11-21; `specs/stories/20261121-reduce-estimation-mental-po.md`; `…-tech.md` |
| **Packages** | backend, agents |
| **Created** | 2026-11-21 |
| **Ready** | 2026-11-21 (human:「开工」+ answers 一并关掉 / 近乎为0 / 题库先不动) |
| **Implemented** | 2026-11-21 |

## 1. Intent

**Problem:** Grade 3–4 math packs include too many *estimate / round / mental strategy* items. The child can often compute the exact answer; asking only for an estimate feels like filler. Contributing causes:

1. `FS-20260907-math-kp-rebalance` kept `解题方法（基础）：估算检验` active for every grade and **inserted** `乘除估算` for G3/G4.
2. The least-practiced planner therefore schedules those KPs regularly.
3. The LLM can also phrase non-estimation KPs as “mental strategy / estimate” stems.

**Outcome:** New G3/G4 math diagnostics schedule **near-zero** dedicated estimation skills, and newly generated questions for ordinary operation KPs ask for **exact** answers.

**In scope:**
- Soft-deactivate dedicated estimation KPs for **math G1–G6**: `乘除估算`, `解题方法（基础）：估算检验`.
- Ensure G3/G4 still have ≥6 active **non-estimation** mul/div KPs (insert one replacement for G3 if needed).
- Prompt rule (Express + agents): unless the KP itself is estimation, do not make estimate/round/mental-strategy the primary task.
- Idempotent script with `--dry-run` / `--audit-only`.
- Patch `rebalance_math_kps.js` so a re-run cannot re-activate these estimation KPs.

**Out of scope:**
- Hard-DELETE of KP or question rows.
- Changing feedback triage’s estimation skip (`ESTIMATION_CONTEXT`) — keep working for legacy bank items.
- Full operation-family planner quotas (separate follow-up from FS-20260907).
- English / Chinese subjects; KP admin UI.
- Mass-retiring every historical estimate question (**leave bank rows**; inactive KPs are not planned).

## 2. Context for agents (non-negotiables)

- Diagnostic loads only `is_active IS NULL OR is_active = TRUE` KPs.
- Prefer **soft-deactivate** over DELETE so history / scores stay valid.
- Do not invent curriculum beyond the proposed defaults and §4 answers.
- Secrets via `.env.local`; scripts must not print connection strings.
- Stack: `backend/` Express + Neon; `agents/` prompts parity where stems are generated.
- Related: `FS-20260907-math-kp-rebalance` (Done) — this slice **narrows** that keep-list / insert set for estimation.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given math G1–G6, When the reduce script has been applied, Then there is **0** active KP with `name_cn = '乘除估算'`.
2. **AC-2** — Given math G1–G6, When the reduce script has been applied, Then there is **0** active KP with `name_cn = '解题方法（基础）：估算检验'`.
3. **AC-3** — Given math G3 and G4, When active mul/div KPs are counted with classifier `乘|除|multipl|division` **and excluding** name/description match `/估算|estimat/i`, Then each grade has **≥ 6** such KPs.
4. **AC-4** — Given the reduce script is run twice, When the second run finishes, Then deactivate/insert counts for already-applied rows are **0** (idempotent).
5. **AC-5** — Given generation prompts (Node `backend/lib/prompts.js` and agents `agents/app/prompts/diagnostic.py`), When the KP is **not** an estimation KP, Then instructions forbid stems whose primary task is estimate / round-to-nearest / mental strategy / 估算 / 四舍五入 (exact computation required instead).
6. **AC-6** — Given a G3 or G4 math diagnostic plan after apply, When the plan’s KP ids are resolved to names, Then none of the planned names are `乘除估算` or `解题方法（基础）：估算检验`.

## 4. Open questions

| # | Question | Proposed default | Answer (who / when) |
|---|----------|------------------|---------------------|
| 1 | Grade scope for deactivating `估算检验` / estimate KPs? | G1–G6 | **G1–G6 一并关掉** (human 2026-11-21) |
| 2 | Intensity? | Near-zero dedicated estimation in new packs | **近乎为0** (human 2026-11-21) |
| 3 | Legacy bank questions on deactivated KPs? | Leave rows | **先不动** (human 2026-11-21) |
| 4 | G3 mul/div floor after removing `乘除估算`? | Insert non-estimation ×÷ KP if &lt; 6 | Accepted — use `两位数除一位数` if needed |
| 5 | Keep estimation special-case in feedback triage? | Yes | Accepted |

Unresolved blocking Ready: none.

## 5. Agent-executable engineering instructions

### Approach

1. Add `backend/scripts/reduce_estimation_kps.js` (read `.env.local`; `--dry-run` / `--audit-only` / apply). Marker prefix `reduce-est-kp:20261121` on any INSERT descriptions (must not contain the substring `estimat`).
2. For math `grade_subject` **G1–G6**:
   - `UPDATE knowledge_points SET is_active = false` where `name_cn` IN (`乘除估算`, `解题方法（基础）：估算检验`) and currently active.
   - Audit non-estimation mul/div count; if G3 (or G4) &lt; 6, INSERT one bilingual ×÷ KP `两位数除一位数` (idempotent on `name_cn`).
3. Update generation prompts:
   - `backend/lib/prompts.js`
   - `agents/app/prompts/diagnostic.py`  
   Rule text (intent): *For knowledge points that are not estimation skills, do not ask the student to estimate, round to the nearest ten/hundred, or use “mental strategy” as the goal. Ask for the exact answer. Estimation stems only when the KP name/description itself is estimation / 估算.*
4. Patch `backend/scripts/rebalance_math_kps.js`: drop `估算检验` from KEEP list; remove `乘除估算` from G3/G4 ADDS so rebalance cannot re-activate them.
5. Run audit print: per-grade active estimation KP count + non-estimation mul/div count.
6. Manual smoke: confirm active pool has 0 target estimation names (AC-6 via audit of active pool / plan inputs).

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/scripts/reduce_estimation_kps.js` | New idempotent deactivate + optional insert + audit |
| `backend/scripts/rebalance_math_kps.js` | Stop keeping/re-adding estimation KPs |
| `backend/lib/prompts.js` | Anti-estimation stem rule for non-estimation KPs |
| `agents/app/prompts/diagnostic.py` | Same rule |
| Neon `knowledge_points` | `is_active` updates; optional INSERT |
| `backend/test/reduceEstimationPrompts.test.js` | Assert prompt strings contain the forbid rule |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Diagnostic KP load | Unchanged SQL; benefits from fewer active estimation KPs |
| Feedback triage | Unchanged estimation skip |
| Scores / history | Inactive KP scores may still appear (OK) |

### Data model

- Tables: `knowledge_points` only  
- Columns: `is_active`, `name_cn`, `name_en`, `unit_name_*`, `description`, `sort_order`, `grade_subject_id`, `difficulty_avg`  
- Migration: runtime script (no schema change)  
- Rollback: re-set `is_active=true` on logged deactivated ids; DELETE optional inserts by description marker

### Error / result shape

- Script exits non-zero on DB error; dry-run prints planned UPDATEs/INSERTs only.

## 6. Quality constraints

- Idempotent; safe to re-run.
- Do not print secrets.
- Bilingual fields on any INSERT.
- Do not weaken figure-coverage behavior (`FS-20261119`).
- Do not reactivate previously culled 解题方法 rows from FS-20260907.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | Script `--audit-only`: estimation_active=0 (includes `乘除估算`) G1–G6 | **pass** |
| AC-2 | Same audit: no active `解题方法（基础）：估算检验` G1–G6 | **pass** |
| AC-3 | Audit mul_div_non_est ≥ 6 for G3/G4 (G3=6 after insert, G4=8) | **pass** |
| AC-4 | Second apply: 0 deactivate / 0 insert | **pass** |
| AC-5 | `backend/test/reduceEstimationPrompts.test.js`; `agents/tests/test_estimation_prompt_ban.py` | **pass** |
| AC-6 | Active pool audit: estimation_active=0 ⇒ planner cannot schedule those names | **pass** (via active-pool; live generate smoke not run) |

## 8. Test plan

- `--dry-run` first; review planned ids.
- Apply once; `--audit-only` for AC-1..3.
- Apply second time; confirm idempotent (AC-4).
- Grep/prompt review (AC-5).
- Optional: one G4 diagnostic smoke for plan names (AC-6).

## 9. Definition of Done

- [x] FS was **Ready** before coding/DB apply started  
- [x] All ACs verified (§7)  
- [x] **As-built** filled  
- [x] Diff scoped to this FS  
- [x] Status set to **Done** (or Follow-ups listed)  
- [x] No secrets in the diff  

## 10. As-built (fill after code)

**What shipped:**
- `backend/scripts/reduce_estimation_kps.js` (`--dry-run` / apply / `--audit-only`)
- Neon: deactivated **8** estimation KPs (6× `估算检验` G1–G6 + 2× `乘除估算` G3/G4); inserted **1** G3 KP `两位数除一位数` (marker `reduce-est-kp:20261121`)
- `backend/scripts/rebalance_math_kps.js`: removed `估算检验` from KEEP; removed `乘除估算` from G3/G4 ADDS
- Prompt ban in `backend/lib/prompts.js` + `agents/app/prompts/diagnostic.py`
- Tests: `backend/test/reduceEstimationPrompts.test.js`, `agents/tests/test_estimation_prompt_ban.py`

**How to run / verify:**
```powershell
cd backend
node scripts/reduce_estimation_kps.js --audit-only
npm test -- test/reduceEstimationPrompts.test.js
cd ../agents
python -m pytest tests/test_estimation_prompt_ban.py -q
```

**After (active pools):**

| Grade | active | estimation_active | mul_div_non_est |
|-------|-------:|------------------:|----------------:|
| G1 | 34 | 0 | 6 |
| G2 | 34 | 0 | 6 |
| G3 | 37 | 0 | 6 |
| G4 | 39 | 0 | 8 |
| G5 | 44 | 0 | 6 |
| G6 | 44 | 0 | 6 |

**Known limits / deltas vs plan:**
- Marker is `reduce-est-kp:20261121` (not `reduce-estimation:…`) so `/estimat/` classifier does not false-positive.
- AC-6 verified via active-pool audit (planner only sees active KPs); no live diagnostic generate in this session.
- Legacy bank estimate questions left intact (will not be planned via inactive KPs).

## 11. Evidence notes (fill after code / PR)

- Commands run:
  - `node scripts/reduce_estimation_kps.js --dry-run` → PASS (8 deactivate, 1 insert)
  - `node scripts/reduce_estimation_kps.js` → APPLY 8/1
  - second apply → 0/0 idempotent
  - `--audit-only` → All AC checks pass
  - `npm test -- test/reduceEstimationPrompts.test.js` → 2 passed
  - `python -m pytest tests/test_estimation_prompt_ban.py -q` → 2 passed
- Review notes: feedback triage estimation skip unchanged; figure coverage unchanged.

## 12. Follow-ups (each needs its own FS later)

- Planner family quotas if estimate-like stems still appear via LLM on other KPs despite prompt ban
- Optional bank retire / avoid for stems matching estimation language on non-estimation KPs
- Deploy prompt changes to production (DB already updated in this session)
