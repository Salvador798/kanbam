# Supabase persistence

Objective: replace IndexedDB/localStorage board persistence with Supabase (auth required) and remove code that is no longer used.
Branch: `feat/supabase-persistence` · Delivery: ask-on-risk · Test runner: `pnpm test` (Vitest), `pnpm typecheck`, `pnpm build`.

## Specs

- S1 (L1): "trabajemos ya con el supabase" — boards, tasks and events are stored in the Supabase tables defined in `src/services/supabase/schema.sql` (`kanbam_boards`, `kanbam_board_events`, `kanbam_profiles`) through `@supabase/supabase-js`, using only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
- S2 (L2): access is "Login obligatorio": email + password sign-in and sign-up with Supabase Auth; without a session no board is shown; sign-out is available from the app header.
- S3 (L1): folder roles — "services/ para trabajar con el fetch, el store es para el control de estado tipo pinia o zustand, el pages/ para las paginas y el layouts/ para el layout, el components/ para los componentes globales". Supabase access lives in `src/services/`, state in `src/stores/`, routes in `src/pages/`, shells in `src/layouts/`, shared UI in `src/components/`.
- S4 (L1): "me elimines las cosas que ya no se van a utilizar como de indexDB" — remove IndexedDB code, the legacy v2/localStorage board layer and migrations, their tests and the `fake-indexeddb` dependency.
- S5 (assumption): theme and saved-view preferences stay per-device in `localStorage` (UI preferences, not board data); JSON export/import stays as a backup feature (v3 format only; v1/v2 import is dropped).
- S6 (assumption): `.env*` files (except `.env.example`) are git-ignored; `.env.example` documents both variables; secret keys stay rejected.
- S7 (assumption): a signed-in user with no boards gets the demo seed workspace created in Supabase; the active board id is a per-device preference.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S4, S5, S6 | delegated (implementer, tech-lead skill) | done (typecheck ok, 809 tests ok, build ok) | this commit |
| T2 | S1, S2, S3, S7 | delegated (implementer, tech-lead skill); independent verifier (risk items 1, 2): 3 blockers fixed in one batch | done (typecheck ok, 885 tests ok, build ok; SQL not run on a live Postgres) | this commit |

## Log

- L1 (2026-12-05, user): "Listo, quiero que me elimines todo lo necesario y trabajemos ya con el supabase de manera de que ya tengas todo ya ordenado de tener el services/ para trabajar con el fetch, el store es para el control de estado tipo pinia o zustand, el pages/ para las paginas y el layouts/ para el layout, el components/ para loscomponentes globales, quiero que me realices eso  me elimines llas cosas que ya no se van a utilizar como de indexDB y esas cosas por favor"
- L2 (2026-12-05, user choice): "Login obligatorio (Recomendado)".
- L3: Mapping: app is vanilla TS, custom hash router and store; store depends only on the `WorkspacePersistence` port (`src/services/ports.ts:41`), so a Supabase adapter replaces `idb-repository.ts` without changing store logic. `theme.ts`/`preferences.ts` import `persistence/v2/storage.ts`; `serialization.ts`/`migrate-v3.ts` import v2 types.
- L4: Verifier on T2 found B1 (replaceAll delete-then-insert), B2 (non-atomic commit → false STALE), B3 (sign-out drops unsaved changes), seed race. Fixed with transactional RPCs `kanbam_commit`, `kanbam_replace_workspace`, `kanbam_seed_workspace` in schema.sql, client-side CHECK validation, unsaved-changes confirm on sign-out. Regression probes added. Pending: run schema.sql on Supabase; e2e suite needs E2E_EMAIL/E2E_PASSWORD.
