# Kanbam

A Kanban app built with **vanilla TypeScript**: no UI framework, a small layered architecture, accessible by design, and backed by Supabase with per-visitor row-level security.

[![CI](https://github.com/Salvador798/kanbam/actions/workflows/ci.yml/badge.svg)](https://github.com/Salvador798/kanbam/actions/workflows/ci.yml)

**Live demo: [kanbam-xi.vercel.app](https://kanbam-xi.vercel.app)** — opens straight into your own board; there is no login or sign-up.

![Board, dark theme](assets/readme/board-dark.png)

<p>
  <img src="assets/readme/board-light.png" alt="Board, light theme" width="70%">
  <img src="assets/readme/board-mobile.png" alt="Board on mobile, dark theme" width="24%">
</p>

> The interface is in Spanish. The code, comments and docs are in English.

## Features

**Board and cards**
- Multiple boards with customizable columns.
- Create, edit and delete cards: title, Markdown description, priority, labels, due date and subtasks.
- Move cards by drag and drop (mouse and touch), by keyboard, or with per-card move buttons.
- Undo / redo, bulk selection and bulk actions, archive, card templates, and JSON export / import.
- Search and filters (text, priority, label, due date) plus saved views.

**Views**
- Board, list (sortable), calendar and metrics views, each on its own hash route.
- Metrics: cumulative flow, cycle time, throughput and WIP aging charts, drawn as accessible SVG.

**Accessibility**
- Cards are focusable; `Alt` + arrow keys move them and each move is announced in an `aria-live` region.
- Focus is restored after re-renders and moved to the page on route changes.
- `prefers-reduced-motion` is respected; light and dark themes follow the system by default.

**Just the board**
- The app opens straight into your own board: no login, no sign-up, no dashboard. Each visitor silently gets an isolated anonymous Supabase session and a seeded workspace of their own.
- "Restablecer datos de ejemplo" in the "⋯" menu throws the workspace away and starts again with fresh sample data.
- If the session cannot be opened (server unreachable or anonymous sign-ins disabled) the app says so and offers "Reintentar"; it never retries by itself.

## Why vanilla TypeScript

The point is to show the fundamentals that frameworks hide: DOM updates, event delegation, focus management, state flow and escaping. The only runtime dependency is `@supabase/supabase-js`; everything else (router, store, history, charts, drag and drop) is written in the repo with strict TypeScript and native browser APIs (`<dialog>`, `<template>`, Drag and Drop, `Blob`).

## Architecture

```mermaid
flowchart TD
  UI["pages / components / layouts"] --> Stores
  Stores --> Domain
  Stores --> Ports["services/ports.ts"]
  Ports -. implemented by .-> Supabase["Supabase adapters (Postgres + Auth)"]
  Ports -. implemented by .-> Local["localStorage (theme, preferences)"]
  Main["main.ts (composition root)"] --> Supabase
  Main --> Local
  Main --> Stores
  Main --> UI
```

- **Domain is pure:** types, validation and immutable operations returning a `Result`. No browser APIs, no imports from other layers.
- **Services are I/O only:** they implement the contracts in `services/ports.ts` and hold no business rules.
- **Stores are factory functions with `subscribe`:** `createBoardStore(deps)` receives its ports, so tests use in-memory fakes.
- **Only `main.ts` knows concrete services;** UI code depends on port types, never on Supabase.
- **Rendering goes through an `html` tagged template** that escapes every interpolated value; events use one delegated listener per component.
- **The URL is the source of truth** for the current view (hash router).

## Security

- Row Level Security is enabled **and forced** on every table; policies filter by `user_id = auth.uid()`, so each visitor only sees their own rows.
- Every visitor is a regular `authenticated` user created with Supabase anonymous sign-ins, under the same policies, so data is never shared between visitors. There are no passwords or e-mail accounts to protect.
- Anonymous users accumulate; `schema.sql` includes an optional cleanup section to prune stale ones.
- Only the publishable key reaches the browser; the config parser rejects `sb_secret_` keys.
- `.env*` files are git-ignored (only `.env.example` is tracked).
- Writes go through transactional `kanbam_*` SQL functions; see [`schema.sql`](src/services/supabase/schema.sql).

## Testing

- **Unit** (Vitest, node): domain, stores, selectors, services and contract tests.
- **UI** (Vitest + happy-dom): components, pages and interaction helpers.
- **End-to-end** (Playwright, desktop and mobile Chromium). No test account is needed: every test opens the app and gets its own anonymous session. It does need a build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` set and anonymous sign-ins enabled on that project.

`pnpm test` currently runs **902 tests in 72 files**. CI runs typecheck, tests and build on every push to `main` and every pull request.

```bash
pnpm test        # unit + UI
pnpm typecheck
pnpm test:e2e    # after: pnpm test:e2e:install (needs the VITE_SUPABASE_* variables)
```

## Getting started

Requires Node.js and `pnpm`, plus a free [Supabase](https://supabase.com) project.

1. `pnpm install`
2. Copy `.env.example` to `.env.local` and fill in your project URL and publishable key.
3. In the Supabase SQL editor, run [`src/services/supabase/schema.sql`](src/services/supabase/schema.sql) (idempotent).
4. Enable **Authentication → Sign In / Providers → Allow anonymous sign-ins**. This is **required**: the app has no login screen and signs every visitor in anonymously, so without it the app only shows "No se pudo abrir el tablero".
5. `pnpm dev`

Other scripts: `pnpm build`, `pnpm preview`, `pnpm test:watch`, `pnpm screenshots` (captures the README images from a running build; set `BASE_URL`).

## Deploy (Vercel)

1. Import the repository in Vercel.
2. Framework preset **Vite**, build command `pnpm build`, output directory `dist` (also set in `vercel.json`).
3. Add the environment variables listed in `.env.example` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).
4. Make sure anonymous sign-ins are enabled in the Supabase project (see Getting started).

The router is hash-based (`#/tablero`), so no SPA rewrite rules are needed.

## Project structure

```text
src/
├── main.ts        # composition root
├── app/           # bootstrap, App wiring, hash router
├── layouts/       # main layout
├── pages/         # board, list, calendar, metrics, status pages
├── components/    # board, charts, management, task, ui
├── stores/        # board, auth, history, workspace loader, selectors/
├── services/      # ports.ts, supabase/ (adapters + SQL), theme, preferences
├── domain/        # pure types, validation and operations
├── lib/           # html template, interaction/, markdown/, utils/
└── styles/        # tokens, base and per-component CSS
tests/             # unit/, ui/, contract/, e2e/
```
