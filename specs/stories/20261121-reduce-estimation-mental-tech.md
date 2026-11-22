# Technical story — Reduce estimation / mental-strategy math questions

**Packages:** `backend` (primary), `agents` (prompt parity if Node prompts are mirrored)  
**Approach:** Soft-deactivate estimation KPs in Neon via an idempotent script; keep mul/div AC floor with a non-estimation replacement for G3 if needed; add generation prompt rules so non-estimation KPs do not emit estimate/mental-strategy stems.

### Background (code)

- Active KP pool drives `buildKnowledgePointIdsPlan` (least-practiced first).
- `FS-20260907` keep-list includes `解题方法（基础）：估算检验`; G3/G4 inserts include `乘除估算`.
- Feedback triage already special-cases estimation `metadata.context` — leave that alone.
- Dedupe comment in `backend/index.js` shows “mental strategy” stems already appear across KPs.

### Files (expected)

| Path | Change |
|------|--------|
| `backend/scripts/reduce_estimation_kps.js` (or extend rebalance) | Soft-deactivate estimation KPs; optional G3 ×÷ replacement insert; `--dry-run` / `--audit-only` |
| `backend/lib/prompts.js` | Rule: unless KP name/description is estimation, forbid estimate/round/mental-strategy as the task |
| `agents/app/prompts/diagnostic.py` | Same rule if agents path generates stems |
| `specs/FS-20261121-reduce-estimation-mental.md` | Governing FS + as-built |

### AC → checks

| AC | Check |
|----|-------|
| AC-1 | Post-script audit: G3/G4 active rows with `name_cn = '乘除估算'` count = 0 |
| AC-2 | Post-script: G3/G4 active `解题方法（基础）：估算检验` = 0 |
| AC-3 | Unit or prompt snapshot + one manual generate smoke: stem for non-estimation KP has no estimate/round/mental-strategy task language |
| AC-4 | Audit: G3/G4 active mul/div **excluding** `/估算|estimat/` ≥ 6 |

### DoD

- FS **Ready** (human) → code/DB → FS As-built + Evidence  
- Script idempotent; no secrets printed  
- Does not break feedback estimation skip logic  

### Out of scope

- Planner rewrite with family quotas (follow-up)  
- Mass-retire bank questions  
- Frontend KP admin  

### Open questions

Same as PO story (grade scope, near-zero vs ≤1, bank retire).
