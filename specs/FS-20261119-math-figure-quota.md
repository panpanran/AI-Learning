# Feature Spec — Force vertical/area figure coverage in G3–G4 math packs

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261119-math-figure-quota |
| **PR** | — |
| **Title** | Each G3/G4 math diagnostic includes ≥1 column-± or area KP slot; synthesize metadata.figure when the model omits it |
| **Feature Key** | Knowledge, Diagnostic, UI, Agent |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-11-19 — after 2 days still no vertical/area figures; human「开工」 |
| **Packages** | backend, agents |
| **Created** | 2026-11-19 |
| **Ready** | 2026-11-19 (human:「开工」) |
| **Implemented** | 2026-11-19 |

## 1. Intent

**Problem:** FS-20261117 added KPs + figure rendering + prompts, but packs rarely hit those KPs (~1/38), and when they do the LLM often omits `metadata.figure`. Additionally Express `normalizeQuestionMetadata` **dropped** `figure` on the compact math shape.

**Outcome:** For **math G3 and G4**, every N=5 plan includes **at least one** slot from `{三位数加减（竖式）, 周长与面积：基础}`. After generation (and bank serve), those skills get a valid `metadata.figure` via server synthesis. Compact metadata normalize now keeps `figure`.

## 2. Context

- Depends on FS-20261117 KPs + `QuestionFigure` UI.
- Live generate path: `routes/diagnostic.js` → agents and/or `dbFirstSelectAndMaybeGenerateWithGpt`.

## 3. Acceptance criteria

1. **AC-1** — Given math G3/G4 and both target KPs in the pool, plan contains ≥1 coverage KP. ✅
2. **AC-2** — Add/sub (or 三位数加减 KP) with nums ≥2 and no figure → `vertical_arith`. ✅
3. **AC-3** — Perimeter & area KP (or geometry nums) without figure → `rectangle`/`triangle`. ✅
4. **AC-4** — Existing valid figure unchanged. ✅

## 4. Open questions

| # | Question | Answer |
|---|----------|--------|
| 1 | Prefer column-± or area when injecting? | Random among available targets. |
| 2 | Grades? | G3 and G4 math only. |

## 5. Engineering — As-built

| Path | Change |
|------|--------|
| `backend/lib/knowledgePointPlanner.js` | `ensureFigureCoverageInPlan`, `shouldForceFigureCoverage` |
| `backend/lib/questionFigure.js` | **new** — parse + synthesize |
| `backend/routes/diagnostic.js` | plan wrap + `stampFiguresOnQuestions` on agents / in-memory / DB-out |
| `backend/index.js` | preserve `figure` in `normalizeQuestionMetadata`; stamp on GPT accept + bank select |
| `agents/app/agents/planner.py` | parity ensure helpers |
| `agents/app/workers/question_figure.py` | **new** |
| `agents/app/orchestrators/diagnostic_run.py` | force coverage + stamp before persist |
| `backend/test/questionFigure.test.js` | **new** |
| `agents/tests/test_question_figure.py` | **new** |

## 6–7. AC → verification

| AC | Check | Result |
|----|-------|--------|
| AC-1 | `ensureFigureCoverageInPlan` unit (JS + Py) | **pass** |
| AC-2 | vertical synthesize unit | **pass** |
| AC-3 | rectangle synthesize unit | **pass** |
| AC-4 | preserve existing figure | **pass** |

## 10. Evidence

```text
cd backend; npm test -- test/questionFigure.test.js
# 8 passed

cd agents; python -m pytest tests/test_question_figure.py tests/test_diagnostic_run_plan.py -q
# 9 passed
```

Deploy: **pushed 2026-11-22** after maxpan audit (110 history rows / 10d: 0 figures; 3× column KP + 2× area KP without metadata.figure). Also tightened KP match to exclude bare `竖式/规范` algorithm KPs so force-coverage actually injects 三位数加减 / 周长与面积.

## 11. Follow-ups

- Optional: backfill legacy bank rows missing figure for KP 4312 / Perimeter & area.
- Circle area π curriculum later.
