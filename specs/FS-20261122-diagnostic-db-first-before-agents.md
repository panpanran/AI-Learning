# Feature Spec

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261122-diagnostic-db-first-before-agents |
| **PR** | — |
| **Title** | Diagnostic: Neon bank (weak KP, unused) before agents AI |
| **Feature Key** | Diagnostic, Agent, Knowledge, Dedupe |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-11-22 — bank reuse after logout; agents short-circuit |
| **Packages** | backend |
| **Created** | 2026-11-22 |
| **Ready** | 2026-11-22 (human 开工) |
| **Implemented** | 2026-11-22 |

## 1. Intent

**Problem:** With `AGENTS_DIAGNOSTIC_RUN` on, `/api/generate/diagnostic` always called Python agents and skipped Express bank-first. Unanswered Neon rows for the student’s weak KPs were never reused.

**Outcome:** Agents path: (1) Neon unused for focus/weak KPs, (2) AI only for shortfall; agents KP list aligned to focus when present.

**In scope:**
- Bank-only select before agents (`skipGptGeneration`)
- Full bank → no agents; shortfall → agents for missing count; merge
- No unfiltered all-KP fallback when focus KPs exist
- Agents `kpList` filtered to focus when focus non-empty

**Out of scope:**
- Per-user pending diagnostic draft
- `questions.created_by`
- Frontend changes
- Broad bank dump when focus bank empty

## 2. Context for agents (non-negotiables)

- Shared bank OK: B sees A’s rows only if they match B’s focus KPs and B has not answered them.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given agents enabled and bank has ≥ N unused focus-KP questions, When generate runs, Then agents is not called and response is bank-sourced.
2. **AC-2** — Given bank yields K &lt; N, When generate runs, Then agents is asked for (N − K) and response merges to N.
3. **AC-3** — Given empty focus bank, When generate runs, Then agents is asked for N.
4. **AC-4** — Given `skipGptGeneration`, When bank &lt; N, Then Express returns bank subset without GPT fill.

## 4. Open questions

| # | Question | Answer |
|---|----------|--------|
| 1 | Broad unused fallback when focus empty? | No |
| 2 | `created_by`? | Out of scope |

## 5. Agent-executable engineering instructions

### Approach

Shipped as below.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/index.js` | `skipGptGeneration` on `dbFirstSelectAndMaybeGenerateWithGpt` |
| `backend/lib/diagnosticBankFirst.js` | plan / merge / orchestrate |
| `backend/routes/diagnostic.js` | Early focus KPs; bank-first then agents |
| `backend/test/diagnosticBankFirst.test.js` | AC-1..3 |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| `POST /api/generate/diagnostic` | `source`: `question-bank` \| `question-bank+agents` \| `agents-service` \| prior Express values |

### Data model

- `none`

## 6. Quality constraints

- Skip agents entirely when bank fills N.
- Stamp figures on returned questions.

## 7. AC → verification map

| AC | Check | Result |
|----|-------|--------|
| AC-1 | `diagnosticBankFirst.test.js` — full bank skips agents | pass |
| AC-2 | same — shortfall merges | pass |
| AC-3 | same — empty bank → agents N | pass |
| AC-4 | `skipGptGeneration` early return in `index.js` (code review) | pass |

## 8. Test plan

- Unit: `npm test -- --run test/diagnosticBankFirst.test.js`
- Manual after deploy: generate → logout → generate → expect bank reuse when unused focus rows exist

## 9. Definition of Done

- [x] Human 开工 before coding
- [x] ACs verified
- [x] As-built filled
- [x] Diff scoped
- [x] Status Done
- [x] No secrets

## 10. As-built

**What shipped:**
- `skipGptGeneration` stops Express GPT when bank-only is requested
- `diagnosticBankFirst` orchestrates bank → agents shortfall
- Agents route computes focus KPs first; bank-first with preferred = focus; agents `kpList` = focus subset when available
- Response `source` reflects bank / bank+agents / agents

**How to run / verify:**
```powershell
cd backend; npm test -- --run test/diagnosticBankFirst.test.js
```

**Known limits / deltas vs plan:**
- AC-4 covered by early-return code path, not a dedicated unit hitting live OpenAI
- Exact “same 5 ids” resume without matching focus KP tags still needs a pending-session FS

## 11. Evidence notes

- Commands run: `npm test -- --run test/diagnosticBankFirst.test.js`
- Output: 7 passed (7)
- Review notes: not pushed/deployed in this change set unless asked

## 12. Follow-ups

- Pending-diagnostic session resume (exact question ids)
- Optional `questions.created_by`
