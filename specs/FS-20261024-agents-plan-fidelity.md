# Feature Spec — Agents plan fidelity + DB-path wiring

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261024-agents-plan-fidelity |
| **PR** | — |
| **Title** | Single KP plan for agents gen; regenerate shortfalls; enable agents gen on Neon path |
| **Feature Key** | Diagnostic, Agent, Dedupe, Knowledge |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-10-24 — review agents; human「听你的，帮我改」 |
| **Packages** | agents, backend |
| **Created** | 2026-10-24 |
| **Ready** | 2026-10-24 (human:「听你的，帮我改」on review recommendations) |
| **Implemented** | 2026-10-24 |

## 1. Intent

**Problem:** Agents `diagnostic_run` builds two independent random plans (`plan` of N and `gen_plan` of N+extra). After dedupe/slice, returned `knowledge_point_ids_plan` does not match question KPs. Dedupe shortfalls never regenerate. Full agents generation is only hooked on Express `!useDb`, so production Neon never uses `/v1/diagnostic/run`.

**Outcome:** One committed coverage plan drives over-gen, post-slice KP stamp, and response plan; one regenerate pass when accepted &lt; N; when `AGENTS_DIAGNOSTIC_RUN=1`, Express tries agents gen on both in-memory and DB paths (DB path persists), falling back to existing Express/GPT/DB pipeline on failure.

**In scope:**
- `agents/app/orchestrators/diagnostic_run.py`: single-plan over-gen, KP realign, one regenerate
- Unit tests for plan fidelity helpers / run behavior (mocked gen when needed)
- `backend/routes/diagnostic.js`: lift agents gen before `!useDb` gate; DB mode `persist: true` + response shape parity

**Out of scope:**
- New agent types (OCR, retrieval)
- Changing quality thresholds / critic policy
- Deploying agents service on Render (`render.yaml`)
- Semantic / Pinecone dedupe inside agents
- Turning `AGENTS_DIAGNOSTIC_RUN` default to on (stays opt-in `0`)

## 2. Context for agents (non-negotiables)

- Stack: Vite React (`frontend/`), Express + Neon (`backend/`), FastAPI agents (`agents/`).
- Seeded `knowledge_points` drive generation; do not invent KP ids.
- Secrets stay in `.env.local`.
- Opt-in flag: `AGENTS_DIAGNOSTIC_RUN` default off; production must set URL + flag intentionally.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given `num_questions=N` and over-gen `ask_n>N`, When `run_diagnostic_run` builds plans, Then `gen_plan` is `coverage_plan + extras` (same prefix as returned `knowledge_point_ids_plan`), not a second independent shuffle of length `ask_n`.
2. **AC-2** — Given accepted questions after dedupe/slice of length `K≤N`, When the run finishes (after optional regenerate), Then for each index `i < K`, `questions[i].knowledge_point_id == knowledge_point_ids_plan[i]`.
3. **AC-3** — Given first-pass accepted count `&lt; N` and unused plan slots remain, When regenerate runs once, Then a second `generate_mcq_batch` is invoked for remaining slots (or buffer) and final length is `min(N, available unique)` without falling back to raw duplicates.
4. **AC-4** — Given `useDb=true`, `AGENTS_SERVICE_URL` set, and `AGENTS_DIAGNOSTIC_RUN=1`, When `/diagnostic/generate` succeeds via agents, Then Express called `/v1/diagnostic/run` with `persist: true` and returned `source: 'agents-service'` with DB-shaped question payload (ids when persist succeeds).
5. **AC-5** — Given agents run fails or returns empty, When generate continues, Then existing Express in-memory GPT or DB-first pipeline still runs (no hard failure solely because agents is configured).

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Should DB path prefer agents over question-bank select when flag on? | Yes for this slice: try agents first when flag on; fall back to DB-first. Bank reuse remains the fallback. (human via「听你的」on P0 wiring) |

## 5. Agent-executable engineering instructions

### Approach

1. Change `run_diagnostic_run` to build `coverage_plan` length N, then `extras` length `ask_n-N`, `gen_plan = coverage_plan + extras`.
2. After first dedupe, if `len(accepted) < N`, one regenerate for remaining plan slots (+ small buffer), dedupe against already accepted hashes/keys, append.
3. Slice to N; stamp `knowledge_point_id` from `coverage_plan[i]`; return that plan.
4. In Express `diagnostic.js`, run agents attempt after plan/progress setup for both branches; `persist: !!useDb`; map DB response shape when `useDb`.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `agents/app/orchestrators/diagnostic_run.py` | Single plan, regen, KP stamp |
| `agents/tests/test_diagnostic_run_plan.py` | AC-1..AC-3 unit tests |
| `backend/routes/diagnostic.js` | Agents before `!useDb`; DB persist + shape |
| `specs/FS-20261024-agents-plan-fidelity.md` | Parity / evidence |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| `POST /v1/diagnostic/run` | Same request; response `knowledge_point_ids_plan` matches stamped question KPs (prefix) |
| `POST` diagnostic generate (Express) | When agents succeed: `source: 'agents-service'`; DB mode questions include `id` when persisted |

### Data model

- Tables / columns: `none` (uses existing `persist_question`)
- Migration: `none`

### Error / result shape

- Agents failure → log + fall through (no new error codes)
- Empty after agents → fall through

## 6. Quality constraints

- At most **one** regenerate pass (latency bound).
- Do not reintroduce rejected duplicates via raw fallback.
- Default flag remains off so Render without agents URL is unchanged.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | `test_gen_plan_extends_coverage_plan` | pass |
| AC-2 | `test_final_questions_kp_match_plan` (+ assert in regen test) | pass |
| AC-3 | `test_regenerate_when_short_after_dedupe` | pass |
| AC-4 | Code review: agents block before `!useDb`; `persist: Boolean(useDb)`; DB-shaped JSON + `source` | pass (manual Neon+agents not run this session) |
| AC-5 | Code review: try/catch → fall through to Express GPT / DB-first | pass |

## 8. Test plan

- Unit: plan construction + KP stamp + regen call (mock `generate_mcq_batch` / dedupe inputs).
- Manual (optional): local agents + Neon with `AGENTS_DIAGNOSTIC_RUN=1`.

## 9. Definition of Done

- [x] FS was **Ready** before coding started  
- [x] All ACs verified (§7)  
- [x] **As-built** filled after implementation  
- [x] Diff scoped to this FS  
- [x] Status set to **Done** (or Follow-ups listed)  
- [x] No secrets in the diff  

## 10. As-built (fill after code)

**What shipped:**
- `build_coverage_and_gen_plan` + `align_questions_to_plan` in `diagnostic_run.py`; one regenerate when short; KP re-stamp after quality.
- Express tries agents gen for **both** `useDb` and in-memory when `AGENTS_DIAGNOSTIC_RUN=1`; DB mode uses `persist: true` and DB-shaped question payload.
- Unit tests in `agents/tests/test_diagnostic_run_plan.py`.

**How to run / verify:**
```powershell
cd agents
$env:PYTHONPATH = (Get-Location).Path
python -m pytest tests/test_diagnostic_run_plan.py -q
# Optional live: AGENTS_SERVICE_URL + AGENTS_DIAGNOSTIC_RUN=1 with Neon useDb
```

**Known limits / deltas vs plan:**
- Live AC-4 Neon+agents E2E not run in this session (agents URL / keys local-only).
- `AGENTS_DIAGNOSTIC_RUN` still defaults off.

## 11. Evidence notes (fill after code / PR)

- Commands run: `python -m pytest tests/test_diagnostic_run_plan.py tests/test_feedback_gate.py -q` → **9 passed**
- Output / CI link: local session 2026-10-24
- Review notes: no new agent types; plan fidelity + wiring only

## 12. Follow-ups (each needs its own FS later)

- Deploy agents on Render + auth on agents API
- Optional ContextRetrievalAgent → `retrieval_snippets`
- Prefer DB-bank select then agents-only for GPT fill (hybrid) if cost/latency requires
