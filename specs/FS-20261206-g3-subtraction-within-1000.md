# Feature Spec — Grade 3 subtraction within 1000

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261206-g3-subtraction-within-1000 |
| **PR** | — |
| **Title** | Add an active Grade 3 math knowledge point for subtraction within 1000 |
| **Feature Key** | Knowledge, Diagnostic |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-06: the child is learning subtraction within 1000; add it to grade 3 |
| **Packages** | backend |
| **Created** | 2026-12-06 |
| **Ready** | 2026-12-06 (human ordered the add in chat; agent did not set Ready) |
| **Implemented** | 2026-12-06 |

## 1. Intent

**Problem:** Grade 3 math has no knowledge point named subtraction within 1000. The closest active point is「三位数加减（竖式）」, which mixes addition and subtraction and is only the column form.
**Outcome:** Grade 3 math has one active knowledge point,「1000以内的减法」, so diagnostics can assign questions to it.
**In scope:** Insert or reactivate that one row for G3 math.
**Out of scope:** Changing Grade 4. Rewriting「三位数加减（竖式）」. Generating a question pack in this change.

## 2. Context for agents (non-negotiables)

- The live list is the `knowledge_points` table. Diagnostics load rows where `is_active` is true.
- Do not invent extra curriculum topics beyond this named point.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given G3 math, when the knowledge points are listed, then an active row exists with `name_cn` = `1000以内的减法`.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Add it to Grade 4 as well? | No. Human asked about grade 3. |

## 5. Agent-executable engineering instructions

### Approach

Upsert one active G3 math knowledge point. If the name already exists and is inactive, reactivate it. Running the script again does not insert a second row.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/scripts/seed_g3_subtraction_within_1000.js` | Idempotent insert |
| `knowledge_points` | One G3 math row |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Diagnostic generation | The new point is included with the other active G3 math points. |

### Data model

- Tables / columns: `knowledge_points` existing columns only
- Migration / ensureTables: none
- Rollback: set `is_active = false` on that row

### Error / result shape

- Missing G3 math grade_subject stops the script with an error and inserts nothing.

## 6. Quality constraints

- Subtraction only. Both numbers are whole numbers from 0 through 1000, and the first is greater than or equal to the second.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | Query G3 math for `name_cn = '1000以内的减法'` and `is_active = true` | pass |

## 8. Test plan

- Run `node scripts/seed_g3_subtraction_within_1000.js` from `backend/`, then repeat the query.

## 9. Definition of Done

- [x] Human ordered this change in chat before the database write (agent did not set Ready)
- [x] AC-1 verified
- [x] As-built filled
- [x] Diff scoped to this FS
- [x] Status Done
- [x] No secrets in the diff

## 10. As-built (fill after code)

**What shipped:** Active G3 math knowledge point id 4315, `1000以内的减法` / `Subtraction within 1000`, sort 64.
**How to run / verify:** `node scripts/seed_g3_subtraction_within_1000.js` from `backend/`, then select that name for G3 math.
**Known limits / deltas vs plan:** The point is in the list the diagnostic can choose. This change did not generate a question set. 「三位数加减（竖式）」 is unchanged. Pushed on master with the vertical-subtraction commit.

## 11. Evidence notes (fill after code / PR)

- Commands run: `node scripts/seed_g3_subtraction_within_1000.js` then a select of that name.
- Output / CI link: `inserted id=4315 sort=64`. Follow-up select returned id 4315, is_active true.
- Review notes: Database row is live. Pushed on master with the vertical-subtraction commit.  

## 12. Follow-ups (each needs its own FS later)

- None.
