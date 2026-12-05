# A/B experiments: `/api/experiments`

Live A/B tests. Code: `server/src/abtest/`. Design, metrics and the full flow: [design/ab-test.md](../../design/ab-test.md).

## How a test runs

```
agent.proposal.validated
  → experiment created: status running · arm A = live store · arm B = live store + the proposal's patches
  → the loop pauses here: nothing is simulated
shoppers arrive (real, or npm run simulate)
  → POST /api/experiments/assign       the server picks each shopper's arm
  → GET  /api/experiments/:id/store    the shopper sees that arm's store
  → POST /api/tracking/events          their events go to the events table
  → after every batch: are there `threshold` finished buyers in EACH arm?
      yes → evaluate (compare A vs B → decide)
            promote → arm B's patches go live (new store version) · demote → dropped
            hold    → keep running to twice the threshold, evaluate once more, then close as held
```

- **Only shoppers on a changed page take part.** A product patch puts only that product's visitors in the test;
  a store-level patch puts everyone in. A test on a bundle takes shoppers who land on one of its items (shoppers land
  on items, never on bundles). Others see the live store and aren't counted.
- **A buyer counts once their visit ends** (a `buy` or `leave` event).
- **One running test per group of shoppers.** A later test that would take the same shoppers (the same product, or
  a bundle and the items inside it, such as B01 and B03, which both hold only W01) is `queued`. Queued tests start
  oldest first when the earlier one closes. Without this, the first running test on an item takes every shopper and
  the other never gets any.
- **Twins.** Simulated shoppers can come in pairs with the same preferences (`pairId`). The server puts one twin in
  each arm, and the comparison is then made pair by pair, which needs far fewer shoppers. It also reports the
  comparison as two independent groups, which is what a real store would see. Real traffic has no twins.
- Threshold: `SHLOOP_BUYERS_PER_ARM` (default **100** finished buyers per arm).

## `Experiment`

| Field | Type | Notes |
|---|---|---|
| `id` | string | `exp_<boot>_001`, `exp_<boot>_002`, …: `<boot>` is 6 hex characters chosen at server start, so ids never repeat across restarts |
| `status` | `queued` \| `running` \| `evaluating` \| `promoted` \| `demoted` \| `held` | |
| `proposal` | `Proposal` | What arm B adds |
| `targets` | string[] | Product ids the patches change; `*` = whole store |
| `threshold` | number | Finished buyers needed in each arm |
| `buyersPerArm` | `{ A, B }` | Finished buyers so far |
| `evaluations` | number | 0, 1 (at the threshold) or 2 (at twice the threshold) |
| `kind` | `clarity` \| `conversion` | From the patches: bundles and options → `conversion`, content fixes → `clarity`. Picks the metric the test is decided on |
| `controlVersionId` | string | Store version arm A shows |
| `result` | `Comparison` \| null | See below |
| `decision` | `{ outcome: promote \| demote \| hold, reasons, alpha, guardrails }` \| null | Set when the test closes |
| `startedAt`, `finishedAt` | ISO string | |
| `seed`, `sessionsPerArm` | number | Kept for compatibility; `sessionsPerArm` equals `threshold` |

`Comparison`:

| Field | Notes |
|---|---|
| `a`, `b` | `ArmMetrics`: `sessions`, `views`, `clicks`, `addToCarts`, `buys`, `revenue`, `ctr`, `cvr`, `aov`, `questionsAsked` (all `ask` events), `revenuePerSession` |
| `kind`, `primary` | The test's kind and the metric the decision is made on: `question_rate` (clarity) or `cvr` (conversion) |
| `tests` | One `MetricTest` per metric (`cvr`, `question_rate`, `revenue_per_session`): `a`, `b`, `diff`, `se`, `better` (`higher` / `lower`), two-sided `pValue`, `pBetter`, `method` (`mcnemar_exact` on ≥ 10 twin pairs, else `two_proportion_z`; `welch_z` for revenue), `n`, and for twins `discordant: { bWins, aWins }` |
| `metric`, `lift`, `pBetter`, `pBetterUnpaired`, `pValue`, `paired` | About **CVR**, as before (the dashboard reads these). `paired`: `{ pairs, bOnly, aOnly, both, neither, pBetter }` or null |

`question_rate` counts shoppers (not questions) who asked about a product under test; a clarity test leaves out bundle
questions (`reason: unclear:bundle_*`).

The decision, with `alpha` = `rules.json → decision.alpha` (0.05) ÷ 2 looks = **0.025**:

1. **demote** if any guardrail is breached: B worse than A by more than its margin, one-sided p < `alpha`.
   Clarity: `cvr` (2 points), `revenue_per_session` (2%). Conversion: `revenue_per_session` (2%), `question_rate` (2 points).
2. **promote** if B is better on the primary metric with `pValue < alpha`.
3. **demote** if B is worse on the primary metric with `pValue < alpha`.
4. otherwise **hold** (at the second look: closes as `held`).

`decision.guardrails` lists each guardrail with its `pWorse` = P(B worse by more than the margin); its p-value is 1 − `pWorse`. Full reasoning: [A/B design, section 5](../../design/ab-test.md#5-evaluation-what-it-measures-and-how-it-decides).

---

## `POST /api/experiments/assign`: which arm each shopper sees

**Body:** `{ "buyers": [ { "buyerId": string, "pairId"?: string, "productId"?: string } ] }`

| Field | Notes |
|---|---|
| `buyerId` | Required. The same buyer always gets the same arm of the same test |
| `pairId` | Twins: the second buyer with the same `pairId` gets the other arm |
| `productId` | The page the shopper lands on; decides whether they're in a test (a product under test, or an item of a bundle under test) |

**Response `201`:** `{ "assignments": [ { "buyerId", "experimentId": string | null, "arm": "A" | "B" | null } ] }`
(`null` = not in a test: show the live store). **`400`** if `buyers` is missing or an entry has no `buyerId`.

```bash
curl -X POST localhost:3000/api/experiments/assign -H 'content-type: application/json' -d '{
  "buyers": [
    { "buyerId": "s7-buyer_0001", "pairId": "s7-buyer_0001", "productId": "W04" },
    { "buyerId": "s7-buyer_0001_twin", "pairId": "s7-buyer_0001", "productId": "W04" },
    { "buyerId": "s7-buyer_0002", "productId": "B01" }
  ]
}'
```
```json
{ "assignments": [
  { "buyerId": "s7-buyer_0001", "experimentId": "exp_3f9a1c_001", "arm": "B" },
  { "buyerId": "s7-buyer_0001_twin", "experimentId": "exp_3f9a1c_001", "arm": "A" },
  { "buyerId": "s7-buyer_0002", "experimentId": null, "arm": null }
] }
```

## `GET /api/experiments/:id/store?arm=A|B`: the store one arm sees

**Response `200`:** `StoreView`. **`400`** if `arm` isn't `A` or `B`; **`404`** for an unknown or queued experiment.

## `GET /api/experiments`: all experiments

**Response `200`:** `Experiment[]`, oldest first.

## `GET /api/experiments/:id`: one experiment

**Response `200`:** `Experiment`. **`404`** `{ "message": "no experiment exp_999", … }`.

After a test closes (a real run: the W04 description fix from the
[A/B design demo](../../design/ab-test.md#demo), `npm run simulate -- --buyers 100 --product W04 --twins --seed 7`; trimmed):

```json
{ "id": "exp_33e6dc_001", "status": "promoted", "kind": "clarity", "targets": ["W04"], "threshold": 100,
  "buyersPerArm": { "A": 100, "B": 100 }, "evaluations": 1,
  "result": { "a": { "arm": "A", "sessions": 100, "cvr": 0.06, "revenue": 294, "questionsAsked": 11, "revenuePerSession": 2.94, … },
              "b": { "arm": "B", "sessions": 100, "cvr": 0.23, "revenue": 1235, "questionsAsked": 1, "revenuePerSession": 12.35, … },
              "kind": "clarity", "primary": "question_rate",
              "tests": {
                "question_rate": { "a": 0.11, "b": 0, "better": "lower", "method": "mcnemar_exact", "pValue": 0.00098,
                                   "pBetter": 1, "discordant": { "bWins": 11, "aWins": 0 }, … },
                "cvr": { "a": 0.06, "b": 0.23, "method": "mcnemar_exact", "pValue": 0.000015, … },
                "revenue_per_session": { "a": 2.94, "b": 12.35, "method": "welch_z", "pValue": 0.0003, … } },
              "lift": 2.833, "pBetter": 1, "pBetterUnpaired": 0.9997, "pValue": 0.00064,
              "paired": { "pairs": 100, "bOnly": 17, "aOnly": 0, "both": 6, "neither": 77, … } },
  "decision": { "outcome": "promote", "alpha": 0.025,
                "reasons": ["Shoppers asking about the product A 11.0% → B 0.0%: p = 9.8e-4 < 0.025 (McNemar exact on 100 twin pairs: B better in 11, A in 0), P(B better) = 1.000"],
                "guardrails": [ { "metric": "cvr", "margin": 0.02, "relative": false, "pWorse": 0.00005, "breached": false },
                                { "metric": "revenue_per_session", "margin": 0.02, "relative": true, "pWorse": 0.00014, "breached": false } ] }, … }
```

B's one question was about a bundle price, so it doesn't count for this clarity test (`question_rate.b` is 0).

## `POST /api/experiments/page-answers`: does a page answer a shopper's need? (simulator)

Used by `npm run simulate` before shoppers shop. Judges the **name and description** only (what a shopper reads), once
per (page text, need), and remembers the answer: by the model when the server has `SOCLAAS_API_KEY`, otherwise by
keyword rules. See [A/B design, 3b](../../design/ab-test.md#3b-simulated-shoppers-what-they-read-and-when-they-ask).

**Body:** `{ "experimentId"?: string | null, "arm"?: "A" | "B" | null, "checks": [ { "productId": string, "need": string } ] }`.
With an experiment and arm it judges that arm's page; without, the live store. `need` is one of `size`, `material`,
`warmth`, `care`, `ingredients`, `lead_time`.

**Response `201`:** `{ "versionId", "answers": [ { "productId", "need", "answered": boolean, "quote": string | null, "by": "llm" | "keywords" } ] }`.
`quote` is the model's words from the page that answer the need (null for keyword rules or a "no").
**`400`** for a missing `checks`, an unknown need or a product not in that store; **`404`** for an unknown experiment.

```bash
curl -X POST localhost:3000/api/experiments/page-answers -H 'content-type: application/json' \
  -d '{ "experimentId": "exp_3f9a1c_001", "arm": "A", "checks": [{ "productId": "W04", "need": "size" }] }'
```
```json
{ "versionId": "v0", "answers": [ { "productId": "W04", "need": "size", "answered": false, "quote": null, "by": "keywords" } ] }
```

## `GET /api/experiments/:id/events`: the test's shopper events

Same as `GET /api/tracking/events?experimentId=<id>`. **Response `200`:** `ShopEvent[]`.

## `POST /api/experiments`: set up a test by hand

Normally the agent does this. **Body:** `{ "proposal": Proposal, "seed"?: number }`.
**Response `201`:** the new `Experiment` (`running`, or `queued` if an open test already takes the same shoppers).
**`400`** if `proposal.patches` is missing.
