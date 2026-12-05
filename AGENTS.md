# Shloop: conventions for anyone (human or agent) changing this repo

Read `docs/ARCHITECTURE.md` first: the loop, the folders and who owns each one.

- **Stay in your folder.** Each module under `server/src/` and `web/` has one owner. Cross-module needs go through
  `server/src/contracts/` (types, `EVENTS`, `StoreApi`, `AnalyticsApi`). Never import another module's
  `*.service.ts` or `logic/`.
- **Contracts are add-only.** Add fields; never rename or remove. Only the contracts owner edits them.
- **Swap fakes in your own module file**, never in `app.module.ts`.
- **Logic in `logic/` as pure functions**; services and controllers stay thin.
- **Server is ESM (NestJS 12).** Relative imports end in `.js` (`'../contracts/index.js'`); JSON imports use
  `with { type: 'json' }`. Use `import.meta.dirname`, not `__dirname`.
- Model calls go only through `server/src/common/llm.service.ts`. Unit tests stub it; never call the network in tests.
  Never print or commit secrets (`.env` is git-ignored).
- Prices come only from the catalog and the seller's rules; a model never invents a price, discount or claim.
- Money is RM with 2 decimals, as in `data/`. Dates are ISO strings. Ids are snake_case.
- Never load `data/_truth/` into a prompt or the app: it is the answer key. `data/fixtures/` is for tests only.
- **Dashboard is Next.js (App Router).** Pages are client components (`'use client'`) that call the Nest API
  through `web/lib/api.ts`; never call the model or read `data/` from the web app.
- Tests: `server/src/**/*.spec.ts`, `server/test/*.spec.ts` (vitest), `web/test/*.test.tsx`. `npm run verify` must
  pass before you push.
- New dependencies change the shared lockfile: agree them with the `common/` owner first.
