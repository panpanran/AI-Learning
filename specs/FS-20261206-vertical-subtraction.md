# Feature Spec — Vertical subtraction within 1000

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261206-vertical-subtraction |
| **PR** | — |
| **Title** | Draw a minus column for subtraction within 1000 |
| **Feature Key** | Diagnostic, Knowledge |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-06: vertical problems show only addition |
| **Packages** | backend, agents |
| **Created** | 2026-12-06 |
| **Ready** | 2026-12-06 (human reported the missing subtraction column; agent did not set Ready) |
| **Implemented** | 2026-12-06 |

## 1. Intent

**Problem:** Grade 3 column figures in the bank are plus signs. Subtraction items sit on other knowledge points and are not drawn as a vertical problem. 「1000以内的减法」was not treated as a column point.
**Outcome:** A question on 「1000以内的减法」with a legal pair is drawn as a minus column, including when one number is 1000. A grade 3/4 plan that reserves a column uses that point when it exists.
**In scope:** Figure synthesis, the reserved column slot, and the generation prompt line.
**Out of scope:** Rewriting old bank rows. Removing addition columns from 「三位数加减（竖式）」.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given the knowledge point 「1000以内的减法」and nums 1000 and 175 with type subtraction, when a figure is ensured, then the figure is `vertical_arith` with op `-`.
2. **AC-2** — Given the same point and type addition, when a figure is ensured, then no column figure is attached.
3. **AC-3** — Given both 「三位数加减（竖式）」and 「1000以内的减法」, when a 5-slot plan reserves a column and an area figure, then the column slot is 「1000以内的减法」.

## 5. Agent-executable engineering instructions

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/lib/questionFigure.js` | Minus column for subtraction within 1000 |
| `backend/lib/knowledgePointPlanner.js` | Reserve that point for the column slot |
| `backend/lib/prompts.js` | Tell the model to use op sub |
| `agents/app/workers/question_figure.py` | Same figure rule |
| `agents/app/agents/form_planner.py` | Same slot rule |

### Data model

- Tables / columns: description text on the existing G3 row `1000以内的减法`
- Migration: none

## 7. AC → verification map

| AC | Check | Result |
|----|--------|--------|
| AC-1 | `draws a minus column for subtraction within 1000, including 1000` | pass |
| AC-2 | `does not turn an addition item on the subtraction point into a minus column` | pass |
| AC-3 | `reserves the subtraction-within-1000 point for the column when it exists` | pass |

## 10. As-built

**What shipped:** Subtraction within 1000 draws a minus column, including 1000. The reserved column slot uses that knowledge point when it is in the list. The live row 4315 description now says the column uses a minus.
**Known limits:** An addition stem on that point is not redrawn as subtraction. Questions already saved keep their old figures. Pushed on master with this commit.

## 11. Evidence notes

- Commands run: `npx vitest run test/questionFigure.test.js` in backend; `python -m pytest tests/test_form_planner.py tests/test_question_figure.py` in agents; `node scripts/seed_g3_subtraction_within_1000.js`.
- Output: vitest 15 passed. pytest 8 passed. `updated id=4315`.
