# Shloop

A store agent for small online sellers. Buyers' questions show where the store page falls short; Shloop
diagnoses the gap, proposes a change (product name, description, options, bundles), checks it against the seller's
rules, A/B tests it on simulated shoppers, and keeps it only if it wins.

> Built for the Sea x OpenAI Regional Codex Hackathon, Malaysia (5 Dec 2026). The shop and every buyer are
> synthetic (`data/`).

## Run

Needs Node 22.12+ (`.nvmrc`).

```bash
npm install
npm run dev                # API on :3000 (docs at /api/docs) + dashboard on :3001
npm run dev:web:fixtures   # dashboard only, on sample data, no server
npm run verify             # typecheck + tests for server and web (no API key needed)
npm run simulate -- --buyers 100 --seed 42                      # simulated buyers → POST /api/tracking/events
npm run simulate -- --buyers 100 --product W04 --twins          # traffic for an A/B test (the server assigns arms)
npm run simulate -- --forever --every 2 --twins                  # live traffic until Ctrl+C (new shoppers each round)
npm run ab:name            # A/B scenarios, agent skipped: ab:name, ab:description, ab:bundle, ab:swap
```

Set `SOCLAAS_API_KEY` in the repo-root `.env` to enable SoCLaaS for the shopper judge. The server loads this file at
startup, and values already set in the server environment take precedence. The client defaults to
`https://soclaas-api.comp.nus.edu.sg/v1` and `x-test-2`. Set `SOCLAAS_BASE_URL` or `SHLOOP_MODEL` to override them.
The shopper judge uses keyword rules when the key is missing or the request fails.

Other optional settings include `SHLOOP_API` (where the dashboard forwards `/api`, default `http://localhost:3000`),
`SHLOOP_PACK` (default `winter`), `SHLOOP_DATA_DIR` (where the packs are, default `data/packs`), `SHLOOP_THRESHOLD`
(distinct customers before the agent proposes, default 5), `SHLOOP_BUYERS_PER_ARM` (finished shoppers per arm before
an A/B test is evaluated, default 100),
`SHLOOP_STATE_DIR` (where `shop-events.jsonl` is written, default `state/`), and `PORT`.

## Layout

```
server/src/
  contracts/   types, events, service tokens, fakes, fixtures   (Wei Jin)
  common/      data pack loader, LLM client, event bus + log    (Jing Min)
  store/       store state, patches, versions                   (Wing Yi)
  agent/       tag → threshold → diagnose → propose → validate  (Brian)
  abtest/      shopper simulator + experiments                  (Jing Min)
  tracking/    shop events table (state/shop-events.jsonl)      (Jing Min)
  analytics/   metrics, statistics, decision, overview          (Wei Jin)
web/           merchant dashboard (Next.js, App Router)         (Wing Yi)
data/          synthetic dataset (read only)
```

How the pieces fit, who owns what, and the rules for working in parallel: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
Every API endpoint, with parameters and examples: [docs/endpoints/](docs/endpoints/README.md).
How A/B tests work end to end (backend, dashboard, data, metrics): [docs/design/ab-test.md](docs/design/ab-test.md).
How a test is evaluated (metrics, p-values, the decision): [docs/design/evaluation-metrics.md](docs/design/evaluation-metrics.md).
How the simulated shoppers behave: [docs/design/simulator.md](docs/design/simulator.md).
The hackathon itself: [docs/hackathon-brief.md](docs/hackathon-brief.md).
