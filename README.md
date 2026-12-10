# Kanbam

A local-feeling Kanban app built with **vanilla TypeScript**: no UI framework, a small layered architecture, accessible by design, and backed by Supabase with per-user row-level security.

[![CI](https://github.com/Salvador798/kanbam/actions/workflows/ci.yml/badge.svg)](https://github.com/Salvador798/kanbam/actions/workflows/ci.yml)

**[Live demo](DEPLOY_URL)** — opens straight into a demo board, no sign-up.

![Board, dark theme](assets/readme/board-dark.png)

| Board, light theme | Board on mobile |
| --- | --- |
| ![Board, light theme](assets/readme/board-light.png) | ![Board on mobile](assets/readme/board-mobile.png) |

> The interface is in Spanish. The code, comments and docs are in English.

## Features

**Board and cards**
- Multiple boards with customizable columns, including informative WIP limits.
- Create, edit and delete cards: title, Markdown description, priority, labels, due date and subtasks.
- Move cards by drag and drop (mouse and touch), by keyboard, or with per-card move buttons.
- Undo / redo, bulk selection and bulk actions, archive, board templates, and JSON export / import.
- Search and filters (text, priority, label, due date) plus saved views.

**Views**
- Board, list (sortable), calendar and metrics views, each on its own hash route.
- Metrics: cumulative flow, cycle time, throughput and WIP aging charts, drawn as accessible SVG.

**Dashboard**
- Home page with a summary of your boards and their overdue / due-soon cards.

**Accessibility**
- Cards are focusable; `Alt` + arrow keys move them and each move is announced in an `aria-live` region.
- Focus is restored after re-renders and moved to the page on route changes.
- `prefers-reduced-motion` is respected; light and dark themes follow the system by default.

**Demo mode**
- A visitor without a session is signed in anonymously and lands on a seeded board. The demo is isolated per visitor, can be restarted, and can be left for the normal login.

## Why vanilla TypeScript

The point is to show the fundamentals that frameworks hide: DOM updates, event delegation, focus management, state flow and escaping. The only runtime dependency is `@supabase/supabase-js`; everything else (router, store, history, charts, drag and drop) is written in the repo with strict TypeScript and native browser APIs (`<dialog>`, `<template>`, Drag and Drop, `Blob`).

## Architecture

```mermaid
flowchart TD
  UI["pages / components / layouts"] --> Stores
  Stores --> Domain
  Stores --> Ports["services/ports.ts"]
  Ports -. implemented by .-> Supabase["Supabase adapters (Postgres + Auth)"]
  Ports -. implemented by .-> Local["localStorage (theme, preferences, sidebar)"]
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

- Row Level Security is enabled **and forced** on every table; policies filter by `user_id = auth.uid()`, so each user only sees their own rows.
- Anonymous demo visitors are regular `authenticated` users under the same policies, so demo data is never shared.
- Only the publishable key reaches the browser; the config parser rejects `sb_secret_` keys.
- `.env*` files are git-ignored (only `.env.example` is tracked).
- Writes go through transactional `kanbam_*` SQL functions; see [`schema.sql`](src/services/supabase/schema.sql).

## Testing

- **Unit** (Vitest, node): domain, stores, selectors, services and contract tests.
- **UI** (Vitest + happy-dom): components, pages and interaction helpers.
- **End-to-end** (Playwright, desktop and mobile Chromium). It needs a real Supabase test account, so it is skipped unless `E2E_EMAIL` and `E2E_PASSWORD` are set.

`pnpm test` currently runs **1019 tests in 81 files**. CI runs typecheck, tests and build on every push to `main` and every pull request.

```bash
pnpm test        # unit + UI
pnpm typecheck
E2E_EMAIL=... E2E_PASSWORD=... pnpm test:e2e   # after: pnpm test:e2e:install
```

## Getting started

Requires Node.js and `pnpm`, plus a free [Supabase](https://supabase.com) project.

1. `pnpm install`
2. Copy `.env.example` to `.env.local` and fill in your project URL and publishable key.
3. In the Supabase SQL editor, run [`src/services/supabase/schema.sql`](src/services/supabase/schema.sql) (idempotent).
4. For the demo, enable **Authentication → Sign In / Providers → Allow anonymous sign-ins**.
5. `pnpm dev`

Other scripts: `pnpm build`, `pnpm preview`, `pnpm test:watch`, `pnpm screenshots` (captures the README images from a running build; set `BASE_URL`).

## Deploy (Vercel)

1. Import the repository in Vercel.
2. Framework preset **Vite**, build command `pnpm build`, output directory `dist` (also set in `vercel.json`).
3. Add the environment variables listed in `.env.example` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).
4. In Supabase, go to **Authentication → URL configuration** and add the deployed URL to **Site URL** and **Redirect URLs**.

The router is hash-based (`#/tablero`), so no SPA rewrite rules are needed.

## Project structure

```text
src/
├── main.ts        # composition root
├── app/           # bootstrap, App wiring, hash router
├── layouts/       # main layout
├── pages/         # home, login, board, list, calendar, metrics, status pages
├── components/    # account, board, charts, management, navigation, task, ui
├── stores/        # board, auth, history, workspace loader, selectors/
├── services/      # ports.ts, supabase/ (adapters + SQL), theme, preferences
├── domain/        # pure types, validation and operations
├── lib/           # html template, interaction/, markdown/, utils/
└── styles/        # tokens, base and per-component CSS
tests/             # unit/, ui/, contract/, e2e/
```
