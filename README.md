# ACES Frontend — CRM Web App

React 18 + TypeScript single-page app for the ACES CRM, a Meta Ads management platform. Built with Vite, styled with Tailwind CSS, data via TanStack Query + axios. It is a static bundle that talks only to the ACES backend (separate repo) — never to Meta or to the agent services directly.

## Role in the multi-VPS architecture

The frontend deploys on the **central VPS together with the backend**: nginx serves the built `dist/` and reverse-proxies `/api/*` to the backend on port 8000. The backend in turn manages a fleet of agent VPSs (one per Meta ad account, each with its own IP). From the frontend's perspective agents are just rows from `/api/agents` — the "store" selector; all agent data flows through the backend.

```
Browser ── HTTPS ──► nginx (central VPS)
                      ├─ /            → static dist/ (this repo)
                      └─ /api/*       → backend :8000 ──► agent VPS fleet / MongoDB
```

## Commands

```bash
npm install
npm run dev      # Vite dev server on :3000, proxies /api → http://localhost:8000
npm run build    # tsc + vite build → dist/
npm run preview  # preview the production build
```

`npm run dev` requires a running backend on `localhost:8000`. No test suite, linting, or CI is configured.

## API base URL and the double-prefix quirk (read before touching networking)

- `src/services/api.ts` creates axios with a **hardcoded relative `baseURL: '/api'`**. Nothing reads `import.meta.env` — the `.env` file's `VITE_APP_URL` is dead. The app therefore assumes the backend is same-origin behind `/api`, which is exactly what the nginx setup provides. (If a cross-origin backend is ever needed, introduce a real `VITE_API_BASE_URL` — none exists today.)
- **Double-prefix quirk:** method paths in `api.ts` are inconsistently prefixed, so effective URLs differ:
  - auth/users/agents/commands/rules/insights paths start with `/api/...` → hit the server as **`/api/api/...`**
  - Meta paths start with `/meta/...` → `/api/meta/...`; health → `/api/healthz`; portfolio is mixed (both shapes)
  - The backend handles both shapes. **Preserve this behavior** — normalize only as a coordinated change on both sides.
- Auth interceptors: requests get `Authorization: Bearer <access_token>` from localStorage; a 401 triggers a token refresh (`/api/auth/refresh`) and a retry, else clears tokens and redirects to `/login` via `window.location.href` (assumes the app is served at the domain root).

## Three UI shells

One codebase, three product modes, dispatched **by route** (`ShellDispatcher` in `App.tsx`); the stored preference only decides where `/` lands (`landingPathFor` in `LayoutModeContext`):

| Shell | Audience | Routes | Layout |
|---|---|---|---|
| **Simple** (default) | End clients | `/today`, `/your-ads`, `/make-more`, `/creatives` | `SimpleLayout` — dark icon rail, `styles/simple.css` |
| **Complex** | Power users | `/action-center`, `/performance`, `/dashboard`, `/campaigns`, `/ad-sets`, `/ads`, `/audiences`, `/agents`, `/users`, `/top-creatives`, `/pixel-events` | `Layout` — 220px sidebar, light theme |
| **Universal** | Multi-account ops (portfolio view) | `/u/today`, `/u/accounts`, `/u/rules`, `/u/activity` | `UniversalLayout` — dark, `styles/universal.css`, account filter via `UniversalScopeContext` |

`/login` is the only public route. `ProtectedRoute` just checks that `access_token` exists in localStorage (no role/expiry check — expiry is handled by the 401 interceptor). Mode is persisted in localStorage `aces-layout-mode` and synced across tabs; **when adding a page to a shell, also add its path to `SIMPLE_PATHS` / `UNIVERSAL_PATHS`** in `LayoutModeContext.tsx` or the dispatcher will render the wrong shell.

## Repository layout

```
frontend/
├── index.html                 # Vite entry; Google Fonts (Syne + DM Sans)
├── vite.config.ts             # :3000, /api proxy, allowedHosts
├── tailwind.config.js         # design tokens (see Theme)
└── src/
    ├── main.tsx               # real entry: QueryClientProvider + <App/>  (src/index.tsx is a dead duplicate)
    ├── App.tsx                # providers, router, ShellDispatcher, ProtectedRoute
    ├── services/api.ts        # ApiService singleton — the entire backend API surface
    ├── contexts/              # Theme, Agent, DateRange, LayoutMode
    ├── hooks/                 # queries.ts (shared TanStack hooks + queryKeys), useCreativeThumbnails, useAdPreviews
    ├── types/index.ts         # all shared TS interfaces
    ├── styles/                # simple.css / universal.css (scoped shell tokens)
    ├── components/            # 24 shared components
    └── pages/                 # complex pages + simple/ + universal/
```

## State & data

- **Contexts** (all persisted to localStorage):
  - `AgentContext` — `agents`, `selectedAgent` (`aces_selected_agent_id`); the "store" selector.
  - `DateRangeContext` — `datePreset` ∈ `today|yesterday|last_7d|last_30d|this_month` (`aces_date_preset`, default `last_7d`).
  - `LayoutModeContext` — `simple|complex|universal` (`aces-layout-mode`, default `simple`), cross-tab synced.
  - `ThemeContext` — light/dark class toggle (`themeMode`); the product is effectively light-only in the complex shell, dark in simple/universal shells via scoped CSS.
- **TanStack Query** (`hooks/queries.ts`): shared cache keys (`queryKeys`) so pages share fetches and Layout's Refresh button can invalidate globally. Client defaults: staleTime 5 min, gcTime 10 min, retry 1.
- Tokens (`access_token`, `refresh_token`) and some ActionCenter UI state live directly in localStorage.

## Key pages & components

- **ActionCenter** (`/action-center`) — flagship dashboard: KPI cards with sparklines, account health, conversion funnel, top creatives with fatigue status, and an expandable "Actions Needed" list that executes optimization recommendations behind a `ConfirmDialog`. Creative status thresholds: Strong (ROAS > 2.5, freq < 3), New (< 3 days), Fading (freq > 3), Kill it (ROAS < 1.5, freq > 4).
- **Performance** — Campaign Health + AI Insights tabs; opens **AIRuleChatbot** (868-line NL→rule builder: schema/generate/preview/create).
- **Campaigns / AdSets / Ads** — hierarchy tables; AdSets has an optimistic ACTIVE/PAUSE toggle with cache rollback on failure.
- **TopCreatives** — creative grid; opens **CreativeAnalysisPanel** (quick AI critique) and **CloneWinnerPanel** (Gemini video analysis + 5 Claude-generated concepts, demo fallback).
- **Agents** — admin CRUD; on create shows the one-time agent token + a `meta_config.json` snippet for provisioning that agent's VPS.
- **SimpleToday / SimpleYourAds / SimpleMakeMore / SimpleTopCreatives** — the consumer shell (shared math in `pages/simple/helpers.ts`; SimpleMakeMore forces a 30-day window).
- **Universal pages** — portfolio KPIs, account table, all rules, activity log (currency display currently hardcoded to €).
- **AIChatPanel** — the complex shell's "Ask AI" slide-in; note it composes answers client-side from optimization analysis results (it does not call `/api/ai-chat`).
- Known dead weight: `pages/AgentDetails.tsx` (unrouted legacy, 1200 lines), `src/index.tsx` (dead entry), sidebar links to `/creative-studio` and `/settings` with no routes, `Login` redirects to `/dashboard` regardless of shell mode, no 404 route.

## Theme

Light-first design system in `tailwind.config.js`: bg `#F7F7F5`, text `#1A1A18`, semantic `critical #D63030` / `warning #C47B00` / `scale #1A7A4A` / `info #1A5FA0`, accent `#3B5BDB`. Fonts: **Syne** (display) + **DM Sans** (body) via Google Fonts in `index.html`. Simple/universal shells override with their own scoped CSS files.

## Deployment (central VPS, alongside the backend)

1. `npm run build` → static `dist/` (build on the VPS or in CI and rsync it).
2. nginx serves `dist/` and proxies the API:
   ```nginx
   server {
     listen 443 ssl;
     server_name crm.example.com;
     root /opt/aces-frontend/dist;
     location /api/ { proxy_pass http://127.0.0.1:8000; proxy_read_timeout 300s; }
     location / { try_files $uri /index.html; }   # SPA fallback — required for deep links
   }
   ```
   The long `proxy_read_timeout` matters: some backend→agent reads take up to 240 s.
3. The app must be served at the domain **root** (auth redirects use absolute `/login`).
4. For `npm run dev` against a remote host, add the hostname to `allowedHosts` in `vite.config.ts` (currently `crm.aceventures.net`).
5. Set the backend's `FRONTEND_URL` to this origin (CORS + password-reset links).

## Splitting out of the monorepo

This directory was `frontend/` in the `CRM` monorepo. Extract with history:

```bash
git clone /path/to/CRM aces-frontend && cd aces-frontend
git filter-repo --subdirectory-filter frontend
git remote add origin git@github.com:<org>/aces-frontend.git
git push -u origin main
```

Cleanup while splitting: delete the committed stale `dist/` from the working tree (it's gitignored going forward), and optionally drop the dead `src/index.tsx` and unrouted `AgentDetails.tsx`. Related repos: `aces-backend` (same VPS) and `aces-agent` (one per Meta-account VPS).
