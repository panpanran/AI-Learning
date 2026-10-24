# Feature Spec — Auth session expiry UX + submit navigation

| Field | Value |
|-------|--------|
| **FS-ID** | FS-20261024-auth-session-ux |
| **PR** | — |
| **Title** | Toast on 401/403; fix post-submit diagnostic clear race |
| **Feature Key** | Auth, UI, Diagnostic |
| **Status** | Done |
| **Owner** | Ran Pan |
| **PO / story refs** | chat 2026-10-24 — son bounced to main after submit; silent logout |
| **Packages** | frontend |
| **Created** | 2026-10-24 |
| **Ready** | 2026-10-24 (human:「按你说的开工」) |
| **Implemented** | 2026-10-24 |

## 1. Intent

**Problem:** After finishing a diagnostic, the UI sometimes jumps away with no explanation. Axios clears JWT on 401/403 and hard-redirects to `/` with no toast; successful submit also `setDiagnostic(null)` which can flash the `/app` welcome state.

**Outcome:** Session expiry always lands on the **login page (`/`)** with a clear message; successful submit reaches Results without wiping the exam UI first; failed submit keeps the exam.

**In scope:**
- `frontend/src/api.ts` — on 401/403: toast (or equivalent visible message) then redirect to `/`
- `frontend/src/App.tsx` — submit success: navigate to Results first; clear diagnostic after navigation (or only on Results mount); do not clear on failure
- i18n keys for session-expired message (zh/en)

**Out of scope:**
- Token refresh / sliding expiry
- Changing JWT lifetime
- Backend auth changes
- grid_in question type (separate FS)

## 2. Context for agents (non-negotiables)

- Stack: Vite React (`frontend/`), Express + Neon (`backend/`), FastAPI agents (`agents/`).
- Secrets stay in `.env.local`.
- Login route is `/` (and `/login`); main menu is `/app`. Expired session → **login**, not a fake logged-in shell.

## 3. Acceptance criteria (testable)

1. **AC-1** — Given a protected API returns 401 or 403 while the user is on `/app` (or `/results` / `/scores` / `/history` / `/feedback`), When the axios interceptor runs, Then `token`/`user` are cleared, a visible session-expired message is shown (zh or en), and the browser navigates to `/` (login).
2. **AC-2** — Given diagnostic submit succeeds, When the client handles the response, Then the user lands on `/results` with answer state; the exam is not left as the empty welcome placeholder on `/app` before Results is shown.
3. **AC-3** — Given diagnostic submit fails (network/5xx), When the catch runs, Then `diagnostic` questions remain on screen and the user is not redirected to `/` solely because of that failure (unless the failure is 401/403, which follows AC-1).

## 4. Open questions

| # | Question | Answer |
|---|----------|--------|
| 1 | Destination on expiry? | Login `/` + toast (human 2026-10-24) |

## 5. Agent-executable engineering instructions

### Approach

1. Add a small toast/banner helper or reuse existing UI pattern if any; set a short-lived `sessionStorage` flag before `location.replace('/')` so login page can show the message after hard redirect.
2. Interceptor: clear storage → set flag/message → `replace('/')`.
3. Submit handler: `navigate('/results', { state })` then clear diagnostic in a way that does not flash welcome (e.g. clear in Results `useEffect` via location state, or navigate with replace and clear after timeout 0 only if path is `/results`).

### Files / areas

| Path / area | Change |
|-------------|--------|
| `frontend/src/api.ts` | 401/403 messaging + redirect |
| `frontend/src/App.tsx` | submit navigation / clear order |
| `frontend/src/LocalAuth.tsx` or login entry | show session-expired banner if flag set |
| i18n locale files | `session_expired` strings |

### API / UI contracts

| Surface | Behavior |
|---------|----------|
| Axios 401/403 | Clear session → message → `/` |
| Submit success | → `/results` with state |

### Data model

- `none`

## 6. Quality constraints

- Message visible at least until user dismisses or logs in again.
- No secrets in logs.

## 7. AC → verification map

| AC | Check | Result |
|----|-------|--------|
| AC-1 | Code: `SESSION_EXPIRED_FLAG` + LocalAuth banner; interceptor sets flag | pass (manual toast not run) |
| AC-2 | Code: navigate then `queueMicrotask` clear diagnostic | pass (code review) |
| AC-3 | Code: catch keeps exam unless 401/403 | pass (code review) |

## 8. Test plan

- Manual primary; optional unit test for interceptor if easy.

## 9. Definition of Done

- [ ] FS **Ready** (human) before coding  
- [ ] ACs verified  
- [ ] As-built + Evidence  
- [ ] Status Done  

## 10. As-built

**What shipped:** Axios 401/403 sets `sessionStorage` flag then `/`; login shows `session_expired` Notification; App `/me` 401 same flag; submit navigates to Results before clearing exam.

**How to verify:** Invalidate token on `/app`, trigger API → login shows warning.

**Known limits:** Toast uses existing Notification on login page (survives hard redirect).

## 11. Evidence

- Commands: `frontend npm run build` → success  
- Manual AC-1 not exercised live this session

## 12. Follow-ups

- Optional proactive “session expiring soon” warning
