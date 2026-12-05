# Shloop architecture

One NestJS server with one feature module per person, a merchant dashboard, and a shared `contracts/` folder.
Modules never import each other's internals: they talk through **service tokens** and **events** defined in
`server/src/contracts/`.

## The loop

```
1. LOOP (stops once the test is set up)
   conversations (POST /api/agent/enquiries or /messages, or `ask` events from shoppers)
   agent:     tag the whole conversation (model) → (product, topic) pairs, 4 topics + none → count distinct
              customers per pair → threshold → diagnose (model: the conversations + product page + merchant's
              rules .md + earlier attempts → one fix) → propose (model writes words, code sets prices: rename,
              description, swap option, new bundle) → validate (rules.json, no model) → merchant-rules check
              (model, can only block)
              emits agent.proposal.validated | agent.proposal.needs_approval | agent.proposal.rejected
              (no key: keyword tags, and a description fix from catalog facts)
   abtest:    on agent.proposal.validated → live test: kind from the patches (content → clarity, bundle/option →
              conversion), A = live store, B = StoreApi.preview(patches) → running (queued if a test on the same shoppers is open);
              the agent holds that product's questions until the test ends

2. TRAFFIC (real shoppers, or `npm run simulate`)
   POST /api/experiments/assign → each shopper's arm · GET /api/experiments/:id/store → that arm's page
   simulated shoppers read only the name + description; POST /api/experiments/page-answers says whether it answers
   their need (size, care…): the model if the server has a key, else keyword rules
   POST /api/tracking/events → events table → tracking.question.asked (to the agent) + tracking.events.appended

3. EVALUATION (automatic)
   abtest:    both arms ≥ 100 finished shoppers (look 1; 200 for look 2) → AnalyticsApi.compare on the kind's metric
              (clarity: fewer shoppers asking · conversion: more buying; twins pair by pair) → decide: promote at
              p < 0.025 with no guardrail breached, demote, or hold (held after look 2)
              emits abtest.experiment.evaluated, abtest.experiment.decided
   store:     on promote → StoreApi.apply(patches) → store.version.created
   agent:     product unlocked; held questions about the page now live count again → if buyers still ask, a new loop
              that sees the earlier attempt
   common:    EventLogService records every event in order → GET /api/events
```

The A/B part in detail (the whole flow, lifecycle, simulated shoppers, when it evaluates, metrics, data, dashboard):
[design/ab-test.md](design/ab-test.md). Every metric, p-value and the decision rule, with flowcharts:
[design/evaluation-metrics.md](design/evaluation-metrics.md). The simulated shoppers, with flowcharts:
[design/simulator.md](design/simulator.md).

A proposal that needs the merchant (bundles, bundle contents, policies) waits in `GET /api/agent/proposals`;
`POST /api/agent/proposals/:id/approve` sends it to A/B like any other.

## Folders and owners

| Folder | Owner | What it holds |
|---|---|---|
| `server/src/contracts/` | Wei Jin | Types, event names, service tokens (`StoreApi`, `AnalyticsApi`), fakes, sample JSON fixtures |
| `server/src/common/` | Jing Min | Pack loader (`data/packs/<pack>`), LLM client, typed event bus, event log |
| `server/src/store/` | Wing Yi | Store state, `applyPatches`, preview, versions, rollback, store API |
| `server/src/agent/` | Brian | Tagger, trigger counter, diagnose, propose, validate, agent API |
| `server/src/abtest/` | Jing Min | Shopper simulator, experiment runner, experiments API |
| `server/src/tracking/` | Jing Min | The shop events table: `POST/GET /api/tracking/events` → `state/shop-events.jsonl` (`ShopEventStore` token) |
| `server/src/analytics/` | Wei Jin | Metrics (CTR, CVR, revenue), comparison (P(B>A), p-value), decision rule, overview API |
| `server/src/app.module.ts`, `main.ts` | Jing Min | Written once. Not edited to swap fakes |
| `server/test/` | Jing Min | End-to-end pipeline test |
| `server/scripts/simulate.ts` | Jing Min | Buyer simulator client: reads the store over HTTP, posts buyer events to the events table |
| `server/scripts/lib/`, `server/scripts/ab/` | Jing Min | Shared traffic client; A/B scenario scripts (`npm run ab:*`) and the versioning check (`npm run ab:versions`) |
| `web/` | Wing Yi | Merchant dashboard (Next.js App Router): one route folder per page in `web/app/` |
| `data/` | Wei Jin | The synthetic dataset (read only) |

Only the owner edits a folder. Need something from another module? Ask its owner, or add a field to the contracts
through Wei Jin.

## How each module starts with no one blocking it

- **Fakes first.** `StoreModule` and `AnalyticsModule` provide `FakeStoreApi` / `FakeAnalyticsApi` from
  `contracts/fakes.ts`. The real `StoreService` / `AnalyticsService` already exist next to them. When the real one is
  ready, its owner changes one line in their own `*.module.ts`:
  `{ provide: StoreApi, useExisting: StoreService }`.
- **Pure logic in `logic/`.** Each module keeps its real work in plain functions (`store/logic/apply-patches.ts`,
  `agent/logic/*.ts`, `abtest/logic/buyers.ts`, `analytics/logic/*.ts`). Services and controllers are thin
  wrappers. Unit tests need no Nest. Each logic file is a good Codex task: contracts + fixtures + "make the tests pass".
- **Fixtures for the UI.** `npm run dev:web:fixtures` runs the dashboard on `contracts/fixtures/*.json` with no
  server. Otherwise the browser calls `/api/*` and `web/next.config.ts` forwards it to the Nest server.
- **Ready-made test cases.** `data/fixtures/patches/winter_*.json` hold candidate patches with the expected
  validator verdict (Brian) and inputs for `applyPatches` (Wing Yi).

## Rules that prevent merge conflicts

1. Contracts are add-only: add fields, never rename or remove. Only Wei Jin edits `contracts/`.
2. All dependencies are installed. Adding one changes `package-lock.json` for everyone: ask Jing Min. On a lockfile
   conflict: take `main`'s lockfile, then `npm install`.
3. No shared registries. A new page is a new folder in `web/app/` (`app/<route>/page.tsx`) plus one line in
   `web/components/Nav.tsx`; page styles go in the route's own `*.module.css`.
4. One branch per person, small PRs, rebase on `main` often. `npm run verify` must pass.
5. Every model call goes through `common/llm.service.ts`. Tests stub it.

## Open decisions (defaults in the skeleton)

| Question | Default in the code |
|---|---|
| Statistics | Content fixes are judged on fewer shoppers asking, bundle and option changes on conversion. `decide()` promotes when B is better with p < 0.025 per look (95% overall over 2 looks) and no guardrail is breached; demotes when B is worse with p < 0.025 on the primary metric or on a guardrail (worse by more than its margin). See [design/ab-test.md](design/ab-test.md#5-evaluation-what-it-measures-and-how-it-decides) |
| Add policy | `draft_policy` patches always need the merchant; never applied by themselves |
| Who approves | Content and option changes go straight to A/B; bundles, bundle contents and policies need approval first |
| Events | The simulator produces per-shopper `view / click / ask / add_to_cart / buy / leave`; history comes from `data/packs/<pack>/events.json` (daily totals) |
| What simulated shoppers read | Name and description only; one need each (size, material, warmth, care, ingredients, lead time), judged by the model when `SOCLAAS_API_KEY` is set, else keyword rules |
| Threshold | 5 distinct customers per (product, topic): `SHLOOP_THRESHOLD` |
| Shoppers per arm | 100 finished per arm before the first look, 200 for the second: `SHLOOP_BUYERS_PER_ARM` |
