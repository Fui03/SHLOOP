# Shloop API

The Nest server (`server/`) serves every endpoint under **`/api`** on port **3000** (`PORT`).
Interactive docs (Swagger) are at **`/api/docs`**. The dashboard (port 3001) forwards its own `/api/*` calls here.

Docs are grouped by owner: each person keeps their own folder up to date.

### Jing Min: [`jing-min/`](jing-min/)

| Area | Doc | Endpoints |
|---|---|---|
| Shop events table | [tracking.md](jing-min/tracking.md) | `POST /api/tracking/events`, `GET /api/tracking/events`, `GET /api/tracking/summary`, `DELETE /api/tracking/events` |
| A/B experiments | [experiments.md](jing-min/experiments.md) | `POST /api/experiments/assign`, `GET /api/experiments/:id/store`, `GET /api/experiments`, `GET /api/experiments/:id`, `GET /api/experiments/:id/events`, `POST /api/experiments`, `POST /api/experiments/page-answers` |
| Pipeline event log | [events.md](jing-min/events.md) | `GET /api/events` |

Also yours: the `npm run simulate` client that posts to the events table (documented at the end of tracking.md; how
the shoppers behave: [design/simulator.md](../design/simulator.md); how a test is judged:
[design/evaluation-metrics.md](../design/evaluation-metrics.md)).

### Wing Yi: [`wing-yi/`](wing-yi/)

| Area | Doc | Endpoints |
|---|---|---|
| Store | [store.md](wing-yi/store.md) | `GET /api/store`, `GET /api/store/products`, `GET /api/store/products/:id`, `POST /api/store/preview`, `GET /api/store/versions`, `POST /api/store/versions/:id/rollback` |

### Brian: [`brian/`](brian/)

| Area | Doc | Endpoints |
|---|---|---|
| Agent | [agent.md](brian/agent.md) | `POST /api/agent/messages`, `GET /api/agent/topics`, `GET /api/agent/proposals`, `GET /api/agent/history`, `POST /api/agent/proposals/:id/approve` |

### Wei Jin: [`wei-jin/`](wei-jin/)

| Area | Doc | Endpoints |
|---|---|---|
| Analytics | [analytics.md](wei-jin/analytics.md) | `GET /api/analytics/overview`, `GET /api/analytics/events` |

## Conventions

- **JSON in and out.** Send `content-type: application/json`.
- **Money** is RM as a number with 2 decimals (`69`, `89.5`), as in `data/`. **Times** are ISO 8601 strings.
- **Status codes:** `GET` returns 200. `POST` returns **201** by Nest's default, except `POST /api/tracking/events`,
  which returns 200 (it can accept some events and reject others in one call).
- **Errors** use Nest's standard shape:
  ```json
  { "message": "no product NOPE", "error": "Not Found", "statusCode": 404 }
  ```
- **No auth.** This is a hackathon prototype.
- **State is in memory**, except the shop events table, which is also written to `state/shop-events.jsonl`
  (`SHLOOP_STATE_DIR`). Restarting the server resets the store versions, agent counts, proposals, experiments and the
  pipeline event log.
- Types named here (`ShopEvent`, `Patch`, `StoreView`, …) are defined in `server/src/contracts/`.

## What is real and what is a placeholder (as of 4 Dec)

| Piece | Status |
|---|---|
| Store | **Real** (`StoreService`, the whole winter pack). `preview` applies `update_content`, `add_faq`, `add_info_block`, `add_option_group` and `add_bundle`; `update_bundle_components` is still TODO |
| Analytics | **Real** (`AnalyticsService`): CVR comparison, twin comparison, decision from `rules.json`. `overview` reads `events.json`; CTR, topics and demand gaps there are TODO |
| A/B tests | **Real**: live arms, server-side assignment, threshold evaluation, queue |
| Shop events table | **Real**: validated, stored in memory and in the JSONL file, forwards questions to the agent |
| Agent | Keyword tagger and threshold are real; diagnosis and proposal are placeholders (an FAQ with "TODO" text, which simulated shoppers don't read, so its tests end `held`); validation is basic |
| Simulated shoppers | Read only the name and description; each has one need (size, care…) judged by the model when the server has `SOCLAAS_API_KEY`, else by keyword rules |

## Try it

```bash
npm run dev                                          # API :3000 + dashboard :3001
curl localhost:3000/api/store/products
npm run simulate -- --buyers 60 --product W04                     # 1. questions → the agent sets up an A/B test
npm run simulate -- --buyers 200 --product W04 --twins --seed 7   # 2. traffic → hold at 100, held at 200 (the agent's TODO FAQ isn't read)
curl localhost:3000/api/experiments
```

For a test that a fix wins (a description change set up by hand), see the Demo in
[design/ab-test.md](../design/ab-test.md#demo); the whole flow is described at the top of that page.
