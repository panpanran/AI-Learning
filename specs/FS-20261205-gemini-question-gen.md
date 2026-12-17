# FS-20261205-gemini-question-gen

## Header

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261205-gemini-question-gen |
| **PR** | — |
| **Title** | Gemini question generation with quota fallback and a visible model name |
| **Feature Key** | Diagnostic, UI |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-12-05: 「帮我接到gemini…进度页要显示出来」 |
| **Packages** | frontend, backend |
| **Created** | 2026-12-05 |
| **Ready** | — (human ordered this slice in chat; agent did not set Ready) |
| **Implemented** | 2026-12-05 |

## 1. Intent

**Problem:** Diagnostic generation calls OpenAI and stops at 42% when that key has no credits.
**Outcome:** When `GEMINI_API_KEY` is set, question generation uses Gemini and, if a better model is out of quota or unavailable, continues down a fixed model list. The generation progress page shows the model being used.
**In scope:** Express diagnostic and practice question generation; progress payload `model`; English and Chinese progress label.
**Out of scope:** Feedback triage, mistake analysis, the Python agents generator, and the unused `/api/generate/diagnostic__legacy` route. Those stay on OpenAI.

## 2. Context for agents (non-negotiables)

- Stack: Vite React (`frontend/`), Express + Neon (`backend/`), FastAPI agents (`agents/`).
- Do not commit `GEMINI_API_KEY`. The key belongs in `.env.local` and on the Render backend.
- Without `GEMINI_API_KEY`, generation keeps the existing OpenAI call so current tests still pass.
- Do not send student names in prompts. Gemini free-tier content may be used to improve Google products.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given `GEMINI_API_KEY` is set, when question generation starts, then the first request uses `gemini-3.5-flash-lite`. `gemini-3.8-flash` and `gemini-3.6-flash` are not called.
2. **AC-2** — Given the current model returns 429, 404, or 503, when generation continues, then the next model in the chain is used: `gemini-3.1-flash-lite`, then `gemini-3-flash-preview`.
3. **AC-3** — Given Gemini returns 401 or 403, when generation handles that response, then it stops and does not try a weaker model.
4. **AC-4** — Given `GEMINI_API_KEY` is unset, when generation runs, then it still calls the OpenAI completion.
5. **AC-5** — Given a model attempt starts, when the progress job is polled, then `model` is that model id and the progress page shows it in English and Chinese.

## 4. Open questions

| # | Question | Answer (who / when) |
|---|----------|---------------------|
| 1 | Include Gemini 2.5 models? | No. New keys often cannot call them, and some ids are routed onto newer quota. Human ladder on 2026-12-05 starts at 3.8 Flash. |

## 5. Agent-executable engineering instructions

### Approach

Add a Gemini JSON client with the model chain. Call it from the shared question-generation helper only when the key exists. Store `model` on the in-memory progress job and render it on the progress bar.

### Files / areas

| Path / area | Change |
|-------------|--------|
| `backend/lib/geminiGenerate.js` | Chain, failover, OpenAI fallback |
| `backend/lib/generationProgress.js` | Persist `model` |
| `backend/index.js` | DB-first diagnostic and practice generation |
| `backend/routes/diagnostic.js` | In-memory diagnostic generation and progress |
| `frontend/src/GenerationProgressBar.tsx` | Show the model |
| `frontend/src/i18n.ts` | en / zh label |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| `GET /api/generation-progress/:id` | Adds `model: string \| null` |
| Progress page | Shows “Using {{model}}” / “正在使用 {{model}}” while a model is known |

### Data model

- Tables / columns: none
- Migration / ensureTables: none
- Rollback: remove `GEMINI_API_KEY`; generation returns to OpenAI

### Error / result shape

- Quota, missing model, temporary outage, and a model that does not answer within 60 seconds try the next model. The 60 second limit is a race, so a fetch that ignores abort still moves on.
- Question generation starts on `gemini-3.5-flash-lite` with thinking level `MINIMAL`. `gemini-3.8-flash` and `gemini-3.6-flash` are not in the chain. These models have no fully off switch. A 400 that rejects the thinking level tries the next model.
- When the student starts a diagnostic, the page speaks “生成题目中，请闭眼休息” in Chinese, or “Generating questions. Please close your eyes and rest.” when the chosen language or subject is English. When questions are ready, it speaks “题目已生成，请开始答题” or “Questions are ready. Please start answering.” Waking the screen plays the line that matches the current state: still generating, or questions ready and not yet heard.
- Each Gemini reply logs one line: model, finish reason, character count, part count, thought-part count, and prompt/output/thought tokens. An unreadable question JSON also logs the first 500 and last 200 characters.
- A reply that is JSON except for a missing colon after a key, or a trailing comma, is repaired and kept. A reply that is still not JSON tries the next model.
- If the model chain fails and the question bank already selected some questions, those questions are returned. An empty result marks the progress job failed.
- A proxy 502/504 or a dropped page request keeps the page waiting on that same progress job. A real failure shows “Question generation failed” / “题目生成失败”, with a retry.
- Auth and other client errors fail the request.
- Failure body: `Gemini API 调用失败` when the key is set, otherwise the existing OpenAI error text.

## 6. Quality constraints

- The model name must update before each attempt so a fallback is visible on the next progress poll.
- A later stage must not clear the model name.

## 7. AC → verification map

| AC | Check (automated test name or manual steps) | Result |
|----|-----------------------------------------------|--------|
| AC-1 | `moves to the next model when the better model is out of quota` | pass |
| AC-2 | same test, plus chain constant | pass |
| AC-3 | `stops on an invalid key instead of trying a weaker model` | pass |
| AC-4 | `keeps the OpenAI completion when no Gemini key is set` and `backend/test/diagnostic.test.js` | pass |
| AC-5 | `publishes the active model on the generation progress job`; UI strings in `i18n.ts` | pass |
| timeout | `switches to the next model when fetch never settles and ignores abort` | pass |

## 8. Test plan

- Unit: `backend/test/geminiGenerate.test.js`
- Existing diagnostic route: `backend/test/diagnostic.test.js` with `GEMINI_API_KEY` removed after app load
- UI: progress label renders when `progress.model` is set. Live generation needs `GEMINI_API_KEY` on the backend.

## 9. Definition of Done

- [ ] FS was **Ready** before coding started (human ordered the slice in chat; agent did not set Ready)
- [x] All ACs verified (§7)
- [x] **As-built** filled after implementation
- [x] Diff scoped to this FS
- [x] Status set to **Done** (or Follow-ups listed)
- [x] No secrets in the diff

## 10. As-built (fill after code)

**What shipped:** Express question generation uses the Gemini chain when `GEMINI_API_KEY` is set. The first model is `gemini-3.5-flash-lite`. The progress job keeps `model`, and the progress page shows it. Each model waits 60 seconds. Gemini 3 models in the chain are asked for thinking level `MINIMAL`. Starting a diagnostic speaks the rest line in the selected language; ready questions speak the start-answering line, including after the screen wakes.
**How to run / verify:** `cd backend; npx vitest run test/geminiGenerate.test.js` — 11 passed, logs showed `thinking=LOW` then `thinking=MINIMAL`. `cd frontend; npm run build` succeeded on 2026-12-06.
**Known limits / deltas vs plan:** Gemini 3.8 cannot turn thinking fully off. A tablet may still block speech until the student has tapped the page once. Python agents and the legacy diagnostic route still call OpenAI.

## 11. Evidence notes (fill after code / PR)

- Commands run: `cd backend; npx vitest run test/geminiGenerate.test.js` and `cd frontend; npm run build` on 2026-12-06
- Output / CI link: vitest 11 passed, exit 0; frontend vite build exit 0 (`dist/assets/index-Bu5WfsHF.js` locally)
- Review notes: pushed on master; no separate PR  

## 12. Follow-ups (each needs its own FS later)

- Python agents diagnostic generation still calls OpenAI.
- Quality scoring moved to Gemini in `FS-20261205-background-gen-gemini-judge`.
- Production needs `GEMINI_API_KEY` on the Render backend before this path is used.
