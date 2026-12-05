# Analytics: `/api/analytics`

Business numbers for the dashboard. The comparison and decision used by experiments live in the same module but are
called in-process (`AnalyticsApi.compare` / `decide`), not over HTTP. Code: `server/src/analytics/`.

> **Currently wired to `FakeAnalyticsApi`:** `overview` returns `contracts/fixtures/overview.json`. The real
> `AnalyticsService.overview()` reads `data/packs/winter/events.json` for revenue by day and conversion; CTR, topics
> by product and demand gaps are still TODO there.

## `GET /api/analytics/overview`

**Response `200`:** `Overview`

| Field | Type | Notes |
|---|---|---|
| `revenueByDay` | `{ date, revenue, orders }[]` | RM per day |
| `conversionRate` | number | 0–1 |
| `ctr` | number | 0–1 |
| `topicsByProduct` | `{ productId, topic, count }[]` | `productId` null = store-wide |
| `demandGaps` | `{ label, count, examples: string[] }[]` | Things buyers asked for that the shop doesn't sell |

```json
{ "revenueByDay": [{ "date": "2026-11-01", "revenue": 1840, "orders": 14 }, …],
  "conversionRate": 0.031, "ctr": 0.42,
  "topicsByProduct": [{ "productId": "B01", "topic": "bundle_swap", "count": 7 }, …],
  "demandGaps": [{ "label": "Ski pants", "count": 2, "examples": ["Do you sell ski pants?"] }] }
```

## `GET /api/analytics/events`: raw shopper events

The shop events table, for the dashboard to compute its numbers (the overview page's metrics). Reads the same
table as [`GET /api/tracking/events`](../jing-min/tracking.md) and takes the same filters.

| Query param | Notes |
|---|---|
| `experimentId`, `arm`, `type`, `buyerId` | Optional, combined with AND |
| `limit` | The last `limit` matching events |

**Response `200`:** `ShopEvent[]`, oldest first.
