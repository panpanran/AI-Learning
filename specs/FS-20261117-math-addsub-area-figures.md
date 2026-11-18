# Feature Spec — G3/G4 explicit 3-digit ± and area figures

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261117-math-addsub-area-figures |
| **PR** | — |
| **Title** | Explicit 三位数加减 + 面积题补强；竖式与几何标注图（非纯文字） |
| **Feature Key** | Knowledge, Diagnostic, UI, Agent |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-11-17 — G3/G4 少见三位数加减与面积；要求竖式图与长宽/高/半径标注；human Ready + 同意 §4；主用年级 G3（儿子在读），后续由 PO 更新所学进度 |
| **Packages** | backend, frontend, agents |
| **Created** | 2026-11-17 |
| **Ready** | 2026-11-17 (human:「ready，都同意」) |
| **Implemented** | 2026-11-17 |

## 1. Intent

**Problem:**  
G3/G4 math has only generic「加减算理与算法」KPs (no named「三位数加减」). 「周长与面积：基础」exists but live bank is almost all perimeter / mis-tagged volume; true area stems are ~0–1 per KP. Diagnostics after the ×÷ rebalance rarely surface these skills. All items are text-only; column arithmetic and labeled geometry are hard to read as pure prose.

**Outcome:**  
1. Active, named KPs for **三位数加减（竖式）** on G3 and G4 math.  
2. 「周长与面积」bank and generation prefer real **area** items (rectangle/square/triangle) with clear formulas.  
3. Questions can render **structured figures** (not photos): vertical ± layout; rectangle/triangle/circle with length/width/height/radius/diameter labels — same pattern as existing `metadata.chart`.

**In scope:**
- Seed/activate G3+G4 KPs: `三位数加减（竖式）` / `3-digit add/sub (column)` (and English `name_en`).
- Prompt + grade guidance: when plan hits these KPs / area KP, require `metadata.figure` and unambiguous stems.
- Frontend renderer for `metadata.figure` on diagnostic, results, history (parallel to `QuestionChart`).
- Agents prompts mirrored with Express prompts.
- Lightweight seed or generate-path rules so area KP is not filled with perimeter-only / volume stems.
- Soft planner bias: when building preferred KPs / focus list, include the new add/sub KP and area KP at least as often as peer geometry/ops KPs (no full planner rewrite).

**Out of scope:**
- AI-generated PNG/photo figures; handwritten OCR of student work.
- Free-form SVG from the model (only structured JSON → app-drawn SVG/CSS).
- Rewriting all historical questions; optional one-shot retire/relabel of worst area-KP mismatches is OK if cheap.
- Circle **area formula** curriculum expansion beyond figure labels (see §4).
- Non-math subjects; grades other than G3/G4 for the new KP names (figure schema may be reusable later).
- Changing default `num_questions` or grid_in mix.

## 2. Context for agents (non-negotiables)

- Stack: Vite React, Express + Neon, FastAPI agents.
- Only seeded / script-inserted `knowledge_points`; do not invent KP ids in prompts.
- Today prompts **forbid** geometry “look at a picture” and only allow `metadata.chart` for bar/pie/line. This FS **extends** that pattern with `metadata.figure` (app-drawn). Shape-**identification** KPs may stay text-property style; measurement/area/column-arith KPs use figures.
- Secrets in `.env.local`. No student PII in fixtures.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given math G3 and G4, When the seed/rebalance script runs, Then each has an **active** KP with `name_cn = '三位数加减（竖式）'` and a matching `name_en` containing `3-digit` and `add/sub` (or `addition`/`subtraction`), idempotent on re-run.
2. **AC-2** — Given KP「周长与面积：基础」on G3 or G4, When a new diagnostic question is generated for that KP, Then the stem or figure asks for **area** (or clearly labeled perimeter if the plan slot is perimeter-only — default **area**), and must not be a volume/surface-area item.
3. **AC-3** — Given a question with `metadata.figure.kind = "vertical_arith"`, When rendered on diagnostic / results / history, Then a column (竖式) layout shows operand digits aligned with the operator, without requiring the student to parse the expression only from prose.
4. **AC-4** — Given `metadata.figure.kind` in `{rectangle, square, triangle, circle}`, When rendered, Then dimension labels from metadata (length/width or base/height or radius/diameter + unit) are visible on the figure.
5. **AC-5** — Given generation for the new 三位数加减 KP, When the model returns JSON, Then `metadata.figure.kind` is `vertical_arith` with `op` ∈ {`add`,`sub`} and digit strings matching `metadata.nums` (or explicit top/bottom fields), and the keyed answer equals the exact arithmetic result.
6. **AC-6** — Given shape-identification KP (not area/measurement), When generated, Then still **no** photo URLs; figures optional; property-text questions remain valid.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Circle: show radius/diameter for **which** asks — circumference intro only, or also **area** πr² on G3/G4? | **Deferred circle area** (labels r/d only). Human Ready 2026-11-17. |
| 2 | One FS or split KP-seed vs figure UI? | **One FS / one slice.** Human Ready 2026-11-17. |
| 3 | Backfill: retire mis-tagged volume questions under area KP? | **Yes, retire** mis-tagged volume/surface under area KP. Human Ready 2026-11-17. |
| 4 | Primary grade for verification | **G3** (son currently). G4 KPs still seeded per AC-1; PO will update curriculum focus over time. |

Unresolved that would block Ready: none.

## 5. Agent-executable engineering instructions

### Approach

1. **KP seed** — Extend `backend/scripts/rebalance_math_kps.js` (or a focused sibling script) to upsert for G3/G4 math `grade_subject_id`:
   - `name_cn`: `三位数加减（竖式）`
   - `name_en`: `3-digit add/sub (column)`
   - `unit_name_*`: Number & Operations / 数与运算
   - `description`: require 3-digit ± 3-digit (or 3-digit ± 2-digit with regrouping), column algorithm; prefer `metadata.figure` vertical_arith.
   - `is_active=true`, sort after existing ops KPs.
2. **Figure schema** (`metadata.figure`) — document and validate (Ajv or shared helper):

```json
// vertical
{ "kind": "vertical_arith", "op": "add"|"sub", "top": "456", "bottom": "378", "unit": null }

// rectangle / square
{ "kind": "rectangle"|"square", "length": 8, "width": 3, "unit": "cm", "ask": "area"|"perimeter" }

// triangle
{ "kind": "triangle", "base": 6, "height": 4, "unit": "cm", "ask": "area" }

// circle (labels only in v1)
{ "kind": "circle", "radius": 5, "diameter": null, "unit": "cm", "ask": "radius"|"diameter"|"circumference" }
```

   Exactly one of radius/diameter required for circle. Digits in vertical_arith must be numeric strings.

3. **Frontend** — Add `QuestionFigure` (SVG/CSS) + `parseQuestionFigure(metadata)`; mount next to stem in `App.tsx` diagnostic, `Results.tsx`, `HistoryPage.tsx` (same places as `QuestionChart`). Do not use illustrative random geometry.

4. **Prompts** — Update `backend/lib/prompts.js` and `agents/app/prompts/diagnostic.py`:
   - Keep ban on **photos** / external image URLs.
   - For 三位数加减 KP / addition|subtraction column items: **require** `metadata.figure.kind=vertical_arith`; stem may say “计算下面的竖式” / “Compute the vertical problem below”.
   - For Perimeter & area KP: prefer `ask=area` with rectangle/square/triangle figure; dimensions only on the figure (avoid leaking the product in the stem when asking for area).
   - Shape **name** questions stay text-properties unless a figure is optional enrichment.

5. **Area bank hygiene** — Script or one-off SQL: list active questions on KP 767/1122 whose stem matches volume/surface; set `retired_at` with reason `FS-20261117 area-KP hygiene` (if §4 #3 accepted).

6. **Tests** — Unit parse/render fixtures for each figure kind; prompt/schema accept figure; KP script idempotent dry-run.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/scripts/rebalance_math_kps.js` or new seed script | Upsert G3/G4 三位数加减 KP; optional area hygiene |
| `backend/lib/prompts.js` | figure rules; area/vertical requirements |
| `agents/app/prompts/diagnostic.py` | same |
| `backend/lib/schemas/diagnostic.schema.js` (if present) | allow `metadata.figure` |
| `frontend/src/QuestionFigure.tsx` (new) | SVG/CSS renderers |
| `frontend/src/parseQuestionFigure.ts` (new) | parse/validate |
| `frontend/src/App.tsx`, `Results.tsx`, `HistoryPage.tsx` | mount figure |
| `frontend` + `backend` tests | fixtures |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Generate question JSON | May include `metadata.figure` as above; still bilingual stem/answer |
| Diagnostic / Results / History UI | If figure present, render below stem (and still show chart if `metadata.chart` exists — rare combo) |
| TTS | Read stem only; do not invent “figure description” unless we add a short alt text later (follow-up) |

### Data model

- Tables: `knowledge_points` rows only (no new columns). Figures live in existing `questions.metadata` JSON.
- Migration / ensureTables: `none`
- Rollback: deactivate new KP (`is_active=false`); frontend ignores unknown figure kinds safely

### Error / result shape

- Unknown `figure.kind` → render nothing (no crash).
- Invalid figure (missing dims) → treat as absent; generation validator should reject new items.

## 6. Quality constraints

- No external image hosting; SVG only.
- Vertical arith: right-align digits; show `+` / `−` and horizontal line.
- Geometry: high-contrast labels; unit string from metadata (default `cm`).
- i18n: labels on figure can stay numeric + unit symbol; stem bilingual as today.
- Do not weaken ×÷ coverage from FS-20260907; add named ± KP rather than removing mul/div KPs.

## 7. AC → verification map

| AC | Check | Result |
|----|-------|--------|
| AC-1 | `node scripts/seed_g3g4_addsub_area_figures.js` + audit | pass (G3 id=4312, G4 id=4313) |
| AC-2 | Prompt rules + area hygiene retire volume under area KP | pass (code + 4 rows retired); live gen pending deploy |
| AC-3 | `QuestionFigure` + diagnostic/results/history mount | pass (code + build) |
| AC-4 | `parseQuestionFigure.test.ts` | pass (3 tests) |
| AC-5 | Prompt requires vertical_arith for column KP | pass (prompt); live gen pending deploy |
| AC-6 | Shape-ID still text/no-photo in system prompts | pass (prompt text) |

## 8. Test plan

- Unit: parse vertical + rectangle + triangle + circle
- Script: idempotent KP upsert
- Manual: G3/G4 math diagnostic — confirm some vertical ± and labeled area figures appear within a few runs

## 9. Definition of Done

- [ ] FS **Ready** (human) before coding  
- [ ] ACs verified  
- [ ] As-built + Evidence  
- [ ] Status Done  

## 10. As-built

**What shipped:**
- Active KPs `三位数加减（竖式）` / `3-digit add/sub (column)` on G3 (4312) and G4 (4313)
- `metadata.figure` parse + SVG/CSS render (`QuestionFigure`) on diagnostic, results, history
- Express + agents prompts: vertical_arith required for column KP; area KP prefers labeled area figures; no photos; circle r/d only
- Bank hygiene: retired 4 volume items mis-tagged under Perimeter & area (G3/G4)
- DB-first bank select now returns `metadata` so figures show on reused questions
- Script: `backend/scripts/seed_g3g4_addsub_area_figures.js`

**How to verify:**
```powershell
cd backend; node scripts/seed_g3g4_addsub_area_figures.js --dry-run
cd frontend; npx vitest run src/parseQuestionFigure.test.ts; npm run build
# Live after deploy: G3 math diagnostic — look for vertical ± and labeled area figures over a few runs
```

**Known limits / deltas:**
- Primary student grade is G3; G4 KP seeded for later.
- Circle area (π) deferred.
- No hard planner quota yet (new KP appears via normal active-KP shuffle / weak-score focus).
- Legacy text-only ±/area bank items not bulk-rewritten with figures.

## 11. Evidence

- Seed script: inserted KP 4312 (G3), 4313 (G4); retired 4 area-KP volume rows; re-run dry-run idempotent.
- `frontend` vitest `parseQuestionFigure.test.ts`: **3 passed**
- `frontend npm run build`: success (`index-BP6A2UTQ.js`)

## 12. Follow-ups

- Circle area (π) curriculum + figure ask=area  
- Alt text / TTS description of figures  
- Planner hard quota (e.g. ≥1 area or ≥1 column-± per N=5 pack)  
- Backfill regenerate legacy add/sub text-only items with figures  
- PO curriculum updates as son progresses beyond G3 focus  

