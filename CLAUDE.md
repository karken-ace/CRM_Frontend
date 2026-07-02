# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with this repository.

## Project Overview

ACES Frontend — React 18 + TypeScript SPA (Vite, Tailwind, TanStack Query, axios) for the ACES CRM Meta Ads platform. Static bundle deployed on the central VPS behind nginx, which proxies `/api/*` to the ACES backend (separate repo, port 8000). The backend manages a fleet of per-account agent VPSs; the frontend never talks to Meta or agents directly.

See `README.md` for the full route map, deployment, and architecture.

## Commands

```bash
npm run dev      # Vite on :3000, proxies /api → localhost:8000 (backend must be running)
npm run build    # tsc + vite build → dist/
npm run preview
```

No tests or linting configured. Entry is `src/main.tsx` (`src/index.tsx` is a dead duplicate — don't edit it).

## Architecture

- **Three shells, dispatched by route** (`ShellDispatcher` in `App.tsx`): Simple (`/today`, `/your-ads`, `/make-more`, `/creatives` — default for end clients), Complex (`/action-center`, `/performance`, `/campaigns`, `/ad-sets`, `/ads`, `/agents`, `/users`, ... — power users), Universal (`/u/*` — dark portfolio view). The localStorage preference (`aces-layout-mode`) only decides where `/` lands. **When adding a page to the simple or universal shell, also add its path to `SIMPLE_PATHS`/`UNIVERSAL_PATHS` in `contexts/LayoutModeContext.tsx`** or it renders in the wrong shell.
- **API layer**: single `ApiService` class in `services/api.ts` (singleton `apiService`). axios `baseURL` is hardcoded `'/api'`; nothing reads `import.meta.env`. Request interceptor injects the JWT from localStorage; response interceptor refreshes on 401 and retries, else hard-redirects to `/login`.
- **Double-prefix quirk**: many `api.ts` paths start with `/api/...`, producing effective URLs like `/api/api/auth/login`, while Meta paths produce `/api/meta/...`. The backend accepts both shapes. Match the existing prefix style of the method group you're editing; never normalize unilaterally.
- **Contexts**: `AgentContext` (selected agent/"store"), `DateRangeContext` (`today|yesterday|last_7d|last_30d|this_month`), `LayoutModeContext`, `ThemeContext`. All persist to localStorage.
- **Data fetching**: shared TanStack Query hooks + `queryKeys` in `hooks/queries.ts` (staleTime 5 min); Layout's Refresh triggers backend sync then invalidates. AdSets uses optimistic status toggles with cache rollback.
- **Auth**: `ProtectedRoute` only checks token presence; JWT payload is `atob`-parsed client-side in layouts for email/role display.

## Key surfaces

- `pages/ActionCenter.tsx` — flagship dashboard (KPIs + sparklines, health cards, funnel, creatives, executable "Actions Needed"). Creative status: Strong (ROAS > 2.5, freq < 3), New (< 3 days), Fading (freq > 3), Kill it (ROAS < 1.5, freq > 4).
- `components/AIRuleChatbot.tsx` — NL→rule builder (schema/generate/preview/create) used by Performance and AdSets.
- `components/CloneWinnerPanel.tsx` — Clone Winner UI (Gemini analysis + Claude concepts via `/api/clone-winner`).
- `components/AIChatPanel.tsx` — "Ask AI" slide-in; composes answers client-side from optimization results (does NOT call `/api/ai-chat`).
- `pages/simple/helpers.ts` — shared metric math for the simple shell.

## Gotchas

- `pages/AgentDetails.tsx` is unrouted legacy (import commented out in `App.tsx`) — don't extend it; its features live in Campaigns/AdSets/Ads/Performance.
- Sidebar links `/creative-studio` and `/settings` have no routes; there is no 404 route; `Login` redirects to `/dashboard` regardless of shell mode.
- App must be served at the domain root (`window.location.href = '/login'` in the interceptor).
- Dev against a remote host requires adding the hostname to `allowedHosts` in `vite.config.ts`.
- Universal shell hardcodes € for currency.

## Theme

Light-first: bg `#F7F7F5`, text `#1A1A18`, `critical #D63030`, `warning #C47B00`, `scale #1A7A4A`, `info #1A5FA0`, accent `#3B5BDB`. Fonts: Syne (display), DM Sans (body). No `dark:` classes in the complex shell; simple/universal shells use their own scoped CSS (`styles/simple.css`, `styles/universal.css`).
