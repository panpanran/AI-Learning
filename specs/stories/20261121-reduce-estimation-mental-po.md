# PO story — Reduce estimation / mental-strategy math questions (G3–G4)

**Title:** Child sees fewer “estimate / mental strategy” items once they can compute exactly

**As a** parent of a Grade 3–4 student,  
**I want** diagnostics to emphasize exact computation and real skills,  
**so that** we are not repeatedly asked to “estimate” numbers the child can already calculate.

### Background

- Child has done many G3–G4 math packs.
- A large share feel like *estimate / round / mental strategy* even when exact arithmetic is appropriate.
- Prior rebalance (`FS-20260907-math-kp-rebalance`) kept `解题方法（基础）：估算检验` active and **added** `乘除估算` for G3/G4 — which increases how often the least-practiced planner schedules estimation slots.

### Acceptance criteria

1. **AC-1** — Given math G3 or G4 after this change, When a new diagnostic KP plan is built from the active pool, Then **no** active KP is the dedicated estimation skill `乘除估算` (soft-deactivated).
2. **AC-2** — Given math G3 or G4 after this change, When active method KPs are listed, Then `解题方法（基础）：估算检验` is **not** active.
3. **AC-3** — Given a non-estimation math KP (e.g. multi-digit ×÷), When the model generates a new question for that KP, Then the stem must ask for an **exact** answer — not “estimate / round to nearest / mental strategy” as the primary task.
4. **AC-4** — Given math G3–G4 after this change, When active mul/div KPs are counted (excluding estimation names), Then each grade still has **≥ 6** active non-estimation ×÷ KPs (add a replacement KP for G3 if deactivating `乘除估算` would drop below 6).

### Out of scope

- Hard-deleting KP or question rows
- Changing English/Chinese subjects
- Full planner family quotas for all operation types
- Auto-retiring every historical estimate question already in the bank (inactive KPs simply stop being planned)

### Open questions

1. [NEEDS CLARIFICATION: Scope — G3–G4 only, or also soft-deactivate `估算检验` (and any estimate KPs) for G1–G2 / G5–G6?]
2. [NEEDS CLARIFICATION: Target intensity — **near-zero** estimation in new packs (proposed default), or allow ≤1 estimation-style item per pack?]
3. [NEEDS CLARIFICATION: Existing bank rows tied to deactivated estimation KPs — leave as-is (won’t be planned), or also mark retired / avoid on bank-first serve?]
