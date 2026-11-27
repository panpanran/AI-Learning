# Feature Spec

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261127-form-agent-and-lint-agent |
| **PR** | — |
| **Title** | Form agent for question presentation; Lint agent for durable feedback rules |
| **Feature Key** | Diagnostic, Agent, Feedback, Knowledge |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-11-27 — lint all feedback; dedicated form agent. Human: 开始帮我做 |
| **Packages** | agents, backend |
| **Created** | 2026-11-27 |
| **Ready** | 2026-11-27 (human 开始帮我做) |
| **Implemented** | 2026-11-27 |

## 1. Intent

**Problem:** Feedback is triaged per item and only briefly injected into the next prompt. Question form (vertical, area figure, plain text) is guessed by the generator and the server defaults a plus-sign column, including on division and non-3-digit items. Area is not guaranteed.

**Outcome:**
- A Form agent assigns each planned question a form and enforces it.
- A Lint agent stores every feedback comment as a durable rule and feeds active lints into the next generation.
- Vertical figures only for 3-digit addition or subtraction, with the matching operator. G3/G4 math plans include both a column slot and an area slot when those KPs exist.

**In scope:** Form planner + enforcement; lint collect/store/load; prompt injection; figure bugfix on agents and Express stamp.

**Out of scope:** New UI for editing lints; formula/chart rendering beyond tagging the form; changing Feedback proposer’s single-item fix behavior.

## 3. Acceptance criteria

1. **AC-1** — Given G3/G4 math and both「三位数加减」and「周长与面积」KPs, When a 5-slot plan is formed, Then the plan contains both KP ids and forms include `vertical_arith` and `area_figure`.
2. **AC-2** — Given a division (or non-add/sub) item, or add/sub that is not two 3-digit integers, When a figure is applied, Then no `vertical_arith` figure remains.
3. **AC-3** — Given addition or subtraction of two 3-digit integers on the column KP, When a figure is applied, Then `vertical_arith.op` is `+` or `-` matching the operation.
4. **AC-4** — Given a parent comment, When lint collection runs, Then a durable lint rule is produced; seed math lints are always available to the generator context even if the database is down.

## 5. Files

| Path | Change |
|------|--------|
| `agents/app/agents/form_planner.py` | new |
| `agents/app/agents/lint_collector.py` | new |
| `agents/app/workers/question_figure.py` | enforce form / op / 3-digit |
| `agents/app/orchestrators/diagnostic_run.py` | call form agent; inject lints |
| `agents/app/orchestrators/feedback_triage.py` | collect lint per item |
| `agents/app/prompts/diagnostic.py` | forms plan |
| `backend/lib/questionFigure.js` | same figure enforcement |

## 7. AC → verification

| AC | Check | Result |
|----|-------|--------|
| AC-1 | `tests/test_form_planner.py` | pass |
| AC-2 | `tests/test_question_figure.py` + `questionFigure.test.js` | pass |
| AC-3 | same | pass |
| AC-4 | `tests/test_lint_collector.py` | pass |

## 10. As-built

**What shipped:** Form agent `plan_question_forms` assigns `vertical_arith` / `area_figure` / `plain` / `formula` / `chart` and, for G3/G4, reserves both a column KP and an area KP. Figure enforcement draws a column only for two 3-digit add/sub integers, with `+` or `-` matching the operation; division and shorter numbers lose the column. Lint agent stores each feedback comment in `generation_lints` and always injects seed rules into the generator `feedback_context.lints`.

**How to run / verify:**
```powershell
cd agents; python -m pytest tests/test_form_planner.py tests/test_lint_collector.py tests/test_question_figure.py tests/test_diagnostic_run_plan.py -q
cd backend; npm test -- --run test/questionFigure.test.js
```

**Known limits:** Formula and chart forms are tagged and prompted, not newly rendered. Lint rows are written when feedback triage runs with `DATABASE_URL`. Not deployed in this change set.

## 11. Evidence

- agents pytest: 16 passed
- backend questionFigure: 12 passed
