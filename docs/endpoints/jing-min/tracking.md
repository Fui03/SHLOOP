# Shop events table: `/api/tracking`

The record of what buyers did on the shop: view, click, add to cart, buy, ask, leave. Producers are the buyer
simulator (`npm run simulate` and the `npm run ab:*` scenario scripts) and, later, live traffic. Readers are analytics and
the dashboard's **Shop events** page.

Every accepted event is kept in memory and appended as one JSON line to
**`state/shop-events.jsonl`** (folder set by `SHLOOP_STATE_DIR`; git-ignored). The file is reloaded when the server
starts. Code: `server/src/tracking/`. Other modules use it through the `ShopEventStore` token.

## The event: `ShopEvent`

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | no | Filled in by the server if missing (`ev_<n>`). The simulator sends `<sessionId>_<n>` |
| `sessionId` | string | **yes** | One visit |
| `personaId` | string | **yes** | Persona or buyer type (`P01`, `budget_buyer`) |
| `type` | `view` \| `click` \| `add_to_cart` \| `buy` \| `ask` \| `leave` | **yes** | |
| `productId` | string \| null | no | Defaults to `null` |
| `value` | number (RM) | no | Defaults to `0`. **Must be > 0 for `buy`** |
| `experimentId` | string \| null | no | `null` for live traffic |
| `arm` | `A` \| `B` \| null | no | `A` = live store, `B` = store with the proposed change |
| `at` | ISO string | no | Filled in with the server time if missing |
| `buyerId` | string | no | Used to count finished buyers per arm |
| `pairId` | string | no | Simulated twins: same preferences, one in each arm |
| `buyerType` | string | no | `window_shopper`, `simple_buyer`, `budget_buyer`, `bundle_customiser`, `unsure_buyer` |
| `reason` | string | no | `ask`: what the page didn't answer (`unclear:<need>`: `size`, `material`, `warmth`, `care`, `ingredients`, `lead_time`; `unclear:bundle_offer` for a bundle price). `leave`: why (`just_browsing`, `over_budget`, `not_worth_it`, `cart_abandoned`, `unclear:<need>`). `add_to_cart` / `buy`: which basket (`set B02`, `W04 only`) |
| `text` | string | no | `ask`: the question the buyer typed |
| `source` | `simulator` \| `live` | no | |

Validation rejects an event when: it isn't an object, `sessionId` or `personaId` is missing, `type` isn't one of the
six, `arm` isn't `A`/`B`/null, `value` is negative or not a number, or a `buy` has no positive `value`.

---

## `POST /api/tracking/events`: add events

**Body**, any of:
- one event: `{ "sessionId": "...", ... }`
- an array: `[ {...}, {...} ]`
- a batch: `{ "events": [ {...}, {...} ] }` (what the simulator sends: the events of one batch of 25 shoppers per call by default)

**Response `200`**

| Field | Type | Notes |
|---|---|---|
| `accepted` | number | How many were stored |
| `rejected` | `{ index, error }[]` | `index` is the position in what you sent |
| `file` | string | Absolute path of the JSONL file |

Valid events are stored even when others in the same call are rejected.

**What else happens after a successful POST** (in this order):
1. every `ask` event is sent to the agent as a buyer question (`tracking.question.asked`);
2. `tracking.events.appended` tells the A/B module which experiments got new events, and it evaluates any that
   reached the threshold. So the POST that pushes an arm over the threshold also returns after the decision.

**Errors:** `400` when the body is an empty array or `{ "events": [] }`.

```bash
curl -X POST localhost:3000/api/tracking/events -H 'content-type: application/json' -d '{
  "events": [
    { "sessionId": "s1", "personaId": "budget_buyer", "buyerId": "buyer_0001", "experimentId": "exp_demo", "arm": "B",
      "type": "buy", "productId": "B02", "value": 69 },
    { "sessionId": "s1", "personaId": "budget_buyer", "type": "buy", "productId": "B02" },
    { "sessionId": "s1", "personaId": "x", "type": "teleport" }
  ]
}'
```
```json
{
  "accepted": 1,
  "rejected": [
    { "index": 1, "error": "buy needs value > 0" },
    { "index": 2, "error": "type must be one of view, click, add_to_cart, buy, ask, leave" }
  ],
  "file": "/…/state/shop-events.jsonl"
}
```

## `GET /api/tracking/events`: read events

**Query parameters** (all optional, combined with AND):

| Param | Example | Notes |
|---|---|---|
| `experimentId` | `exp_demo` | |
| `arm` | `A` | |
| `type` | `buy` | |
| `buyerId` | `buyer_0001` | |
| `limit` | `200` | Returns the **last** `limit` matching events |

**Response `200`:** `ShopEvent[]`, oldest first.

```bash
curl "localhost:3000/api/tracking/events?buyerId=buyer_0001&limit=5"
```
```json
[{ "sessionId": "s1", "personaId": "budget_buyer", "buyerId": "buyer_0001", "experimentId": "exp_demo", "arm": "B",
   "type": "buy", "productId": "B02", "value": 69, "id": "ev_2255", "at": "2026-12-04T07:50:29.954Z" }]
```

## `GET /api/tracking/summary`: counts

**Query:** `experimentId` (optional): count only that experiment.

**Response `200`**

| Field | Type | Notes |
|---|---|---|
| `file` | string | JSONL path |
| `events` | number | |
| `buyers` | number | Distinct `buyerId` (or `sessionId` when there is no buyer id) |
| `byType` | `Record<type, number>` | |
| `byArm` | `Record<"A" \| "B" \| "live", Record<type, number>>` | Events with no arm count under `live` |

```json
{ "file": "/…/state/shop-events.jsonl", "events": 1, "buyers": 1, "byType": { "buy": 1 }, "byArm": { "B": { "buy": 1 } } }
```

## `DELETE /api/tracking/events`: empty the table

Removes **every** event (simulator, experiments and live) from memory and empties the file. For resetting a demo.

**Response `200`:** `{ "deleted": 2255 }`

---

## The simulator that calls these endpoints

```bash
npm run simulate -- --buyers 60 --product W04                      # shoppers on W04: their questions start the agent's loop
npm run simulate -- --buyers 100 --product W04 --twins --seed 7    # traffic that fills the A/B test
npm run simulate -- --forever --every 2 --twins                    # live traffic until Ctrl+C
```

| Option | Default | Notes |
|---|---|---|
| `--buyers` | 100 | Buyers (with `--twins`, twice as many shoppers) |
| `--product` | random pages | Send every buyer to one product page (a single item) |
| `--twins` | off | Each buyer twice with the same preferences; the server puts one in each arm |
| `--seed` | 42 | Buyer ids carry the seed (`s7-buyer_0001`); re-using a seed means the same people come back. Sent again into a running test, they add no finished shoppers but their events are stored twice (revenue counts twice): use a new seed for new people |
| `--batch` | 25 | Shoppers per POST (a twin counts as one shopper; a shopper's events are never split). Keep it at 50 or less: a larger batch can exceed the server's 100 kB JSON limit (413) |
| `--mix` | the normal mix | Shopper-type weights, e.g. `budget_buyer=70,bundle_customiser=15` (unlisted types → 0) |
| `--forever` | off | Keep sending `--batch` new shoppers every `--every` seconds (a new seed each round) until Ctrl+C |
| `--every` | 2 | Seconds between rounds with `--forever` |
| `--api` | `SHLOOP_API` or `http://localhost:3000` | |

For each batch it reloads the live store, asks `POST /api/experiments/assign` for each shopper's arm, gets that
arm's store, asks `POST /api/experiments/page-answers` whether each page answers each shopper's need (once per page
and need), simulates the visits (types in `server/src/abtest/config/buyer-types.json`) and posts their events.
At the end it prints every experiment's progress and decision. How the shoppers behave:
[design/simulator.md](../../design/simulator.md).

The A/B scenario scripts (`npm run ab:name`, `ab:description`, `ab:bundle`, `ab:swap`, `ab:versions`) use the same
client: see [design/ab-test.md](../../design/ab-test.md#try-each-kind-of-change-four-scenario-scripts).
