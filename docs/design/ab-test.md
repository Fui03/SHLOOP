# A/B testing: design and flow

Owner: Jing Min. Code: `server/src/abtest/` (tests and simulated shoppers), `server/src/tracking/` (the events table),
`server/src/analytics/logic/` (metrics and decision, Wei Jin), `server/src/agent/` (what starts a test, Brian),
`web/app/experiments/` and `web/lib/experiments.ts` (dashboard). API reference:
[endpoints/jing-min/experiments.md](../endpoints/jing-min/experiments.md).
Describes `main` as of 4 Dec 2026, after PR #15 (demote needs a significant p-value; simulated shoppers get no reply).
Companion docs: [evaluation-metrics.md](evaluation-metrics.md) (every metric, the p-value calculations and the decision,
with flowcharts) and [simulator.md](simulator.md) (who a simulated shopper is and how a visit goes, with flowcharts).

## In one paragraph

When enough shoppers ask the same kind of question about a product, the agent proposes a change and the A/B module
sets up a **live test**. Arm A is the store as it is; arm B is the store with the change. Shoppers (real ones, or the
simulator) are split between the two arms by the server and shop normally; what they do is written to the **events
table**. Every time new events arrive, the A/B module counts the shoppers who have finished in each arm. When both
arms reach the **threshold** (100 by default), it compares them on the metric that fits the change (a content fix:
**fewer shoppers asking** about the product; a bundle or option change: **more shoppers buying**) and **promotes** B
(the change goes live) when the improvement is significant at 95% and no guardrail got worse, **demotes** it
(dropped) when B is significantly worse, or **holds** (keeps going to twice the threshold, then closes as `held`). **There is no cron or timer**:
every step runs when events are posted. After a test, questions about the page that is now live count again, so if
shoppers keep asking, the loop starts over and the agent sees its earlier attempt.

## The whole flow

```mermaid
flowchart TD
    Q["Shopper asks a question<br/>(POST /api/agent/messages, or an ask event)"] --> T["agent: tag the topic,<br/>count distinct customers per (product, topic)"]
    T -->|"product under test"| H["held until the test ends"]
    T -->|"5th customer (SHLOOP_THRESHOLD)"| D["agent: diagnose → propose patches → validate (rules, no model)"]
    D -->|fail| R["rejected"]
    D -->|"bundle, bundle contents or policy"| M["waits for the merchant<br/>(POST /api/agent/proposals/:id/approve)"]
    D -->|pass| X
    M -->|approved| X["abtest: create the test<br/>kind from the patches · A = live store · B = preview(patches)"]
    X -->|"another open test on the same shoppers"| QU["queued"]
    QU -->|"that test closed"| RUN
    X --> RUN["running: product locked for the agent"]
    RUN --> S["Shoppers: POST /assign → arm · read their arm's page → shop<br/>→ POST /api/tracking/events"]
    S --> C{"both arms ≥ threshold?<br/>(look 1 at N, look 2 at 2N)"}
    C -->|no| S
    C -->|yes| E["analytics: compare on the kind's metric → decide"]
    E -->|"hold at look 1"| S
    E -->|promote| P["store: apply patches → new live version"]
    E -->|"demote, or hold at look 2"| K["live page stays (arm A)"]
    P --> U["agent: unlock, count held questions about the page now live"]
    K --> U
    U -->|"still ≥ 5 customers asking"| D
```

Step by step:

1. **Questions.** A shopper's question reaches the agent either directly (`POST /api/agent/messages`) or as an `ask`
   event in the events table (forwarded as `tracking.question.asked`). The agent tags it with one of six topics
   (keyword rules for now) and counts **distinct customers** per (product, topic).
2. **Trigger.** The 5th customer (`SHLOOP_THRESHOLD`) on one (product, topic) fires a trigger once. Questions about a
   product that is under test are **held** instead of counted.
3. **Proposal.** The agent diagnoses, proposes patches and validates them with rules (no model): an unknown target
   fails; `add_bundle`, `update_bundle_components` and `draft_policy` wait for the merchant; everything else passes
   and is sent to A/B (`agent.proposal.validated`). Today diagnosis and proposal are placeholders: **every proposal is
   an FAQ with "TODO" text**, whatever the topic.
4. **Test set-up** (abtest). Targets = the products the patches change. The **kind** comes from the patches
   (`clarity` for content, `conversion` for bundles and options). Arm A = a snapshot of the live store, arm B = a
   preview with the patches; both stay fixed for the whole test. The test is `running` (or `queued` behind another
   test on the same shoppers) and the agent locks the product.
5. **Traffic.** Each arriving shopper gets an arm from the server (sticky; twins split), reads that arm's page and
   shops. Their events go to `POST /api/tracking/events`. A shopper is finished after a `buy` or a `leave`.
6. **Evaluation**, inside the same POST: when both arms have 100 finished shoppers, analytics compares them on the
   kind's primary metric and checks the guardrails. Promote (p < 0.025, no guardrail breached), demote, or hold; a
   hold gets one more look at 200 per arm, then closes as `held`.
7. **After.** Promote → the store applies the patches as a new live version. In every case the agent unlocks the
   product, resets its counts and counts the held questions that are about the page now live (B if promoted, else A).
   If 5 customers still ask, the loop starts again from step 3, and the diagnosis sees this attempt
   (`GET /api/agent/history`). The next queued test starts.

## Lifecycle of a test

```mermaid
stateDiagram-v2
    [*] --> queued: proposal validated or approved, but an open test already takes the same shoppers
    [*] --> running: proposal validated or approved (or POST /api/experiments by hand)
    queued --> running: the earlier test on those shoppers closed
    running --> evaluating: both arms ≥ threshold (or ≥ 2× after a hold)
    evaluating --> running: first evaluation says "hold"
    evaluating --> promoted: primary metric better, p < 0.025, no guardrail breached
    evaluating --> demoted: a guardrail breached, or primary metric worse, p < 0.025
    evaluating --> held: still "hold" at 2× the threshold
    promoted --> [*]
    demoted --> [*]
    held --> [*]
```

`evaluating` lasts only for the duration of one function call, so the dashboard almost never sees it.

## End-to-end sequence (one test)

```mermaid
sequenceDiagram
    autonumber
    participant Sim as Shoppers (npm run simulate)
    participant AB as abtest
    participant Store as store
    participant Track as tracking (events table)
    participant Agent as agent
    participant An as analytics

    Sim->>Track: POST /api/tracking/events {ask events}
    Track-->>Agent: tracking.question.asked → tag, count customers
    Note over Agent: 5th customer → diagnose → propose → validate
    Agent->>AB: agent.proposal.validated {proposal}
    AB->>Store: snapshot() = arm A · preview(patches) = arm B · kind from the patches
    AB-->>Agent: abtest.experiment.started → agent locks the product
    Note over AB: status running — the loop waits for shoppers

    loop every batch of shoppers (25 by default)
        Sim->>AB: POST /api/experiments/assign {buyers}
        AB-->>Sim: {experimentId, arm} per buyer
        Sim->>AB: GET /api/experiments/:id/store?arm=A|B (cached per arm)
        Sim->>AB: POST /api/experiments/page-answers (new page + need pairs only)
        Note over Sim: each buyer shops on their arm's page
        Sim->>Track: POST /api/tracking/events {events}
        Track->>Track: append to memory + state/shop-events.jsonl
        Track-->>Agent: tracking.question.asked (one per ask) → held while the product is under test
        Track-->>AB: tracking.events.appended {experimentIds}
        AB->>Track: list({experimentId}) → count finished buyers per arm
        alt both arms ≥ threshold × look
            AB->>An: compare(A events, B events, {kind, targets}) → decide(rules.decision, {look, looks: 2})
            AB-->>AB: abtest.experiment.evaluated
            AB-->>Store: abtest.experiment.decided → promote: apply(patches) → new version
            AB-->>Agent: abtest.experiment.decided → unlock, recount held questions about the live page
        end
        Track-->>Sim: 200 {accepted, rejected} (after all of the above)
    end
```

---

## Backend

### Pieces

| File | Role |
|---|---|
| `abtest/abtest.service.ts` | Creates tests, assigns arms, serves arm stores, checks the threshold, evaluates, runs the queue |
| `abtest/logic/live.ts` | Pure rules: which products a proposal touches, the test's kind, who takes part, arm hashing, finished buyers, when to evaluate |
| `abtest/abtest.controller.ts` | `/api/experiments` routes |
| `abtest/logic/buyers.ts`, `abtest/logic/needs.ts` | Simulated shoppers: who they are, what they read, when they ask, what they buy |
| `abtest/page-judge.service.ts` | Does a page's name + description answer a shopper's need (model or keyword rules), cached |
| `scripts/simulate.ts` | Sends simulated shoppers to the server over HTTP |
| `tracking/tracking.service.ts` | The events table; announces new events and questions |
| `analytics/logic/metrics.ts` | Per-arm metrics, the per-metric comparison (twins and independent arms) |
| `analytics/logic/stats.ts` | Significance tests: exact McNemar, two-proportion z, Welch z; guardrail P(worse by more than the margin) |
| `analytics/logic/decide.ts` | Promote / demote / hold from the comparison and the shop's rules |
| `store/store.listener.ts` | Applies a promoted test's patches as a new store version |
| `agent/agent.service.ts` | Locks a product during its test; recounts its questions afterwards |

### 1. Creating a test

Triggered by the event `agent.proposal.validated` (sent by the agent for a proposal that passed validation, or after
the merchant approves one), or by `POST /api/experiments` by hand.

- **Targets**: the product ids the patches change (`product:W04` → `W04`). A store- or category-level patch targets
  everything (`*`).
- **Audience** (`audienceOf`): the targets plus the items inside a target bundle, i.e. the pages whose shoppers the
  test takes.
- **Queue**: if another open test (running, or queued before it) has an overlapping audience, the new one is
  `queued`. When a test closes, queued tests start oldest first once nothing running or older takes their shoppers.
  (A shopper is in at most one test, the first running one on their page, so two tests on the same shoppers can't
  run side by side: B01 and B03 both hold only W01.)
- **Kind** (`testKindOf`): `conversion` if any patch is `add_bundle`, `update_bundle_components` or
  `add_option_group`; otherwise `clarity`. Stored on the experiment as `kind`; it decides the metric (section 5).
- **Starting** takes two snapshots and keeps them for the whole test:
  arm A = `StoreApi.snapshot()`, arm B = `StoreApi.preview(patches)`. Then status → `running` and
  `abtest.experiment.started` is emitted (the agent locks the product).
- Id: `exp_<boot>_001`, `exp_<boot>_002`, … in creation order, where `<boot>` is 6 random hex characters chosen when
  the server starts (e.g. `exp_3f9a1c_001`). Experiments live in memory but the events table is kept on disk, so an
  id must never repeat across restarts: otherwise a new test would count an old test's shoppers (this happened before
  the fix: ids restarted at `exp_001`, and the first new test after a restart was promoted at once with the previous
  run's 111 / 109 shoppers). `server/test/restart.e2e.spec.ts` guards it.

### 2. Assigning shoppers to arms

`POST /api/experiments/assign { buyers: [{ buyerId, pairId?, productId? }] }`

1. Find the first `running` test (oldest first) that takes the shopper's landing `productId`:
   - its targets include that product, or are `*` (a store-level change); or
   - it is a test on a **bundle that holds that item** in arm B (e.g. a test on set B05 takes shoppers landing on
     W05 or W07). Shoppers land on items, never on bundles, so without this a bundle test would get no traffic.

   None → `{ experimentId: null, arm: null }`: the shopper sees the live store and is not counted.
2. Already assigned in this test → same arm again (sticky).
3. Twin (`pairId`) whose partner is already assigned → the **other** arm.
4. Otherwise a stable 50/50 split: a 32-bit FNV-1a hash of `"<experimentId>:<pairId ?? buyerId>"`, even → A, odd → B.

Assignments are remembered in memory per test (`buyerId → arm`, `pairId → first twin's arm`).

### 3. Collecting results

Shoppers post their events to `POST /api/tracking/events` (`view`, `click`, `ask`, `add_to_cart`, `buy`, `leave`). Each event carries `experimentId` and `arm` (from step 2),
`buyerId`, and for twins `pairId`. A shopper is **finished** once they have a `buy` or a `leave` event; only finished
shoppers count towards the threshold, and only their events go into the comparison.

Real traffic would send the same events. The simulator (next section) is how we generate traffic today.

### 3b. Simulated shoppers: what they read and when they ask

Code: `abtest/logic/buyers.ts` (the visit), `abtest/logic/needs.ts` (needs and the judge), `abtest/page-judge.service.ts`.

- **What a shopper reads:** the product's **name and description** only (the team doc's product schema). FAQs, info
  blocks, option lists and the catalog's attributes are not read, so adding an FAQ changes nothing for them.
- **Their need:** each shopper wants to know one thing before buying, drawn from what the product's catalog attributes
  can answer (so the true answer exists and the seller could write it down):

  | Need | From attributes | Asked, for example |
  |---|---|---|
  | `size` | `size_rule`, `inseam_cm`, `fit`, `garment_measurements`, `serves`… | "Nothing on the page says how X fits. Does it run small?" |
  | `material` | `material`, `fabric`, `wool`, `fill`, `sheerness` | "What material is this? The page says nothing about it." |
  | `warmth` | `rated_for`, `wind`, `water` | "Is X warm enough for Japan in winter?" |
  | `care` | `care`, `storage` | "Can it go in the washing machine? The page says nothing about washing." |
  | `ingredients` | `allergens`, `gelling_agent`, `caffeine` | "Is there gelatine in it? I couldn't find ingredients in the description." |
  | `lead_time` | `lead_time_days` | "If I order X now, how soon can it be ready?" |

  Shoppers ask in their own words: each need has four phrasings (`QUESTIONS` in `needs.ts`), picked by the visit's
  `phrasing` die, so twins ask the same way. Three of the four mention the page ("says nothing", "the description
  doesn't…"); one is a plain question. The agent's keyword placeholder tagger only recognises a description problem by
  the words "description", "says", "stated" or "means", so it tags the plain ones `none`; the default 60-shopper W04
  run still gives 7 tagged shoppers, above the trigger's 5. Once the agent has a model tagger, the share of plain
  questions can go up. The phrasings avoid words the tagger routes to other topics (change, bundle, delivery…).

  W04 (leggings) shoppers need `size` or `care`; a product with none of these attributes (W12 hand warmers) raises no
  doubts.
- **Is it answered?** Decided once per (page text, need) and remembered, so twins in A and B get the same verdict for
  the same text and a run is repeatable:
  - with `SOCLAAS_API_KEY` on the server: the model, through `common/llm.service.ts`. It sees only the name and
    description and must quote the words that answer; a "yes" whose quote isn't on the page counts as "no";
  - otherwise (and in tests): keyword rules, deliberately strict ("Sizes S to XL", "between sizes", "68 cm" answer
    `size`; "the size of a water bottle" doesn't). Everyday words that only look like an answer don't count either:
    "available in store" is not care, "the set contains two pairs" is not ingredients, "dress up or down" and "soft
    fabric" are not material, "top-rated" is not warmth.

  `npm run simulate` asks the server through `POST /api/experiments/page-answers` and prints how many checks the model
  made. In-process runs (unit tests) use the keyword rules.

**Who a shopper is** (`makeBuyers`, fixed for the shopper). Five types (window shopper 55%, simple buyer 15%, unsure
buyer 15%, budget buyer 8%, bundle customiser 7%) give `[min, max]` ranges (`abtest/config/buyer-types.json`); each
shopper draws their own numbers from their type's ranges: what they want, budget, how much they value it, and four
rates: `curiosity`, `askPropensity`, `doubtTolerance`, `checkoutRate`. Their need is drawn last.

What they want: one item, or (with their type's `wantsTwo`) several. Several-item wishes come from the contents of a
set the shop sells (leggings + 2 pairs of ankle socks = B02), or from mock demand in `abtest/config/wishes.json`:
items shoppers want together whether or not a set sells them (long johns + 2 pairs of crew socks; leggings + crew
socks). Demand is the same in both arms; only the page differs. Budget buyers and bundle customisers also have a
`partialValue` below 1: a basket with only part of what they want is worth less to them, so without a fitting set
they may leave instead of buying half. Without it, a bundle could never change whether someone buys.

**A visit, step by step** (`runBuyer`). Every decision compares a die with one of the shopper's rates:

```mermaid
flowchart TD
  V[view] -->|browse < curiosity| C[click]
  V -->|else| L1[leave: just_browsing]
  C --> N{name + description<br/>answer their need?}
  N -->|yes, or no need| B
  N -->|no| Q{ask < askPropensity}
  Q -->|yes| ASK[ask: unclear:need,<br/>wording from the phrasing die<br/>nobody replies] --> T
  Q -->|no| T{tolerate < doubtTolerance<br/>decide without the answer}
  T -->|yes| B
  T -->|no| L3[leave: unclear:need]
  B[best basket within budget] -->|wants several, no basket gets them all:<br/>askBundle < askPropensity| BQ[ask: unclear:bundle_offer]
  B --> D{worth it?}
  BQ --> D
  D -->|none, or not worth it| L4[leave: over_budget / not_worth_it]
  D -->|yes| CART[add_to_cart]
  CART -->|checkout < checkoutRate| BUY[buy]
  CART -->|else| L5[leave: cart_abandoned]
```

1. **Browse.** Curious shoppers click through; the rest leave.
2. **Doubt.** If the page doesn't answer their need, they may ask. The shop has no reply bot and the seller doesn't
   answer, so asking doesn't help: asker or not, they decide without the answer, carrying on if they tolerate not
   knowing (`doubtTolerance`) and leaving otherwise. The question is still recorded and counted. (Until 4 Dec an
   asker "waited for a reply" with a separate, higher rate, so asking into silence made a shopper more likely to buy;
   in 2,000 W04 twin pairs, arm A's conversion was 13.4% instead of 11.7%.)
3. **Choose.** The best basket within budget: one item, several items, or a set that covers them, scored as
   value − price + bundle bonus (value × `partialValue` for a basket with only part of what they want). A set covers
   what they want if each wanted item fills one of its slots, as it comes or by a **swap** its page offers (a `slots`
   option group whose values name items by id, e.g. B02's socks: W06 ankle / W07 crew / W08 knee-high), at the swap's
   surcharge. If no basket gets them everything they want, they may ask for a bundle price, then buy part or leave.
4. **Buy.** Into the cart, then check out or abandon.

**The dice** (`rollVisit`). All seven dice of a visit are thrown up front, in a fixed order, whether or not the visit
reaches that decision: `browse`, `ask`, `wait`, `tolerate`, `askBundle`, `checkout`, `phrasing`. (`wait` is no longer
used, since nobody replies, but it is still thrown so the dice after it keep their values.) **Twins** (`--twins`) are two
copies of one shopper, one in each arm, with the same rates and the same dice, so a pair can only differ because of
the page. Throwing dice only on the branches taken would break this: an arm-A twin who asks would use up dice its
arm-B twin doesn't, and every later decision (checkout included) would get a different die. Before this was fixed,
35% of W04 twin pairs that both reached the cart split on buying for no reason but that. `buyers.spec.ts` guards it.
New dice go at the end of the list, so existing ones keep their values.

What this means today (keyword rules, 100 twin pairs):

| Change | Result |
|---|---|
| The agent's TODO FAQ on W01 | Same page text in both arms → twins act the same (0 of 200 pairs differ) → hold, then `held` at 200 |
| W04 description adds sizing and care | 11% of A's shoppers asked, none of B's (p = 0.001) → `promoted` |

### 4. How it waits for the threshold (no cron, no timer, no polling)

It is **event-driven**. Every successful `POST /api/tracking/events`:

1. stores the events (memory + JSONL);
2. emits `tracking.question.asked` for each `ask` event;
3. emits `tracking.events.appended { experimentIds }`;
4. `AbtestService.onAppended` runs `check(id)` for each of those experiments: re-reads that test's events, counts
   finished buyers per arm (`buyersPerArm`), and evaluates if `min(A, B) ≥ threshold × (evaluations + 1)`.

`@nestjs/event-emitter` calls listeners **synchronously**, so all of this, including evaluation, the store update and
the agent's recount, happens **inside the POST request**, before it returns. Consequences:

- The decision lands within milliseconds of the batch that crosses the threshold, and that batch's response already
  reflects it (the simulator prints the result right after posting).
- **No traffic, no decision.** A test with too few shoppers stays `running` forever; there is no time limit.
- Evaluation happens only at batch boundaries, so arms usually overshoot the threshold a little (e.g. 105 / 105).
- Node runs one request at a time through this code, so two evaluations of the same test can't overlap.
- It evaluates at most **twice** (at N and 2N), never on every batch: checking again and again until something looks
  significant would inflate false wins.

### 5. Evaluation: what it measures and how it decides

`AnalyticsApi.compare(eventsOfFinishedA, eventsOfFinishedB, { kind, targets })` returns a `Comparison`, then
`AnalyticsApi.decide(comparison, rules.decision, { look, looks: 2 })` returns the `Decision`.

**Two kinds of test.** The kind comes from the proposal's patches (`abtest/logic/live.ts → testKindOf`) and is stored on
the experiment as `kind`. It picks the **primary metric**, the one the decision is made on:

| Kind | Patches | Topics that lead to it | Primary metric | Better |
|---|---|---|---|---|
| `clarity` | `update_content`, `add_faq`, `add_info_block` (and anything else that isn't below) | meant for `product_name_misleading`, `product_description_misleading`, `policy_misleading` | `question_rate` | lower |
| `conversion` | `add_bundle`, `update_bundle_components`, `add_option_group` | meant for `bundle_offer`, `bundle_swap` | `cvr` | higher |

The kind follows the **patches**, not the topic. Today the agent's placeholder proposer writes an FAQ for every topic,
so every test it starts is a `clarity` test; a `conversion` test needs a bundle or option patch (by hand, or once the
proposer writes them).

Why a content fix is judged on questions, not sales: it exists because shoppers kept asking, and most shoppers who
ask still buy, so conversion barely moves and the test would sit at "hold". The question rate measures the problem
the agent found directly.

**The metrics (`Comparison.tests`, one `MetricTest` each)**

| Metric | Definition |
|---|---|
| `question_rate` | Shoppers with at least one **relevant** `ask` ÷ shoppers. Relevant = about a product under test (`targets`; `*` = any), and for a clarity test not a bundle question (`reason: unclear:bundle_*`, which a description can't answer). Counted per shopper, not per question, so one chatty shopper counts once (as the agent's trigger does) |
| `cvr` | Shoppers with at least one `buy` ÷ shoppers |
| `revenue_per_session` | Revenue ÷ shoppers, counting 0 for those who didn't buy. Catches a bundle that sells more but cheaper |

Rates, not counts: arms rarely end with exactly the same number of shoppers (e.g. 105 / 112).

**Significance tests** (`analytics/logic/stats.ts`). All p-values are two-sided.

| Data | Test |
|---|---|
| Proportions, ≥ 10 twin pairs (simulator) | **Exact McNemar**: only pairs whose twins differ count; is the B-vs-A split further from 50/50 than chance? |
| Proportions, independent arms (real traffic) | Two-proportion z-test (pooled) |
| Revenue per shopper | Welch z-test |

Each `MetricTest` also has `pBetter`, the Bayesian P(B better) (Beta(1,1) posteriors; for twins Beta(1 + B wins,
1 + A wins)), shown next to the p-value.

**The decision** (`analytics/logic/decide.ts`):

| Outcome | Rule |
|---|---|
| demote | any **guardrail** breached: B worse than A by more than the margin, one-sided p < α for this look |
| promote | primary metric better in B **and** p-value < α for this look |
| demote | primary metric **worse** in B **and** p-value < α for this look |
| hold | otherwise; at the second look a hold closes the test as `held` (the live page stays) |

Every outcome but hold needs a significant p-value, so promote and demote are symmetric. Until 4 Dec demotion used the
Bayesian P(B worse) ≥ `reject.p_worse_min` (0.8), roughly a one-sided test at 20%: on independent traffic a change
with no effect was demoted about half the time (three such checks, two looks), and with twins 2 split pairs against B
(McNemar p = 0.5) were enough to demote. A false "demoted" is not free: the agent records the attempt as having made
things worse.

A guardrail's one-sided p-value is P(a gap at least this large | B is exactly the margin worse), from the normal
approximation on the arms as independent groups (`pWorseBy` in `stats.ts`; p = 1 − `pWorse`). With 100 shoppers per
arm it takes a large drop to breach one (around 12 points of conversion at a 15–20% rate): guardrails catch clear harm, not small
slips.

**α per look.** `rules.json → decision.alpha` (default 0.05, i.e. 95% confidence) is split evenly across the two
possible looks (Bonferroni): **p < 0.025 at each**. Testing at 0.05 twice would let a change with no effect win about
8% of the time instead of 5%.

**Guardrails** (margins follow `rules.json → decision.guardrails`):

| Kind | Must not get worse | Margin | Why |
|---|---|---|---|
| clarity | `cvr` | 2 points | Fewer questions is no win if shoppers leave silently instead of asking |
| clarity | `revenue_per_session` | 2% of A | |
| conversion | `revenue_per_session` | 2% of A | A bundle priced too low raises conversion and lowers takings |
| conversion | `question_rate` | 2 points | A confusing bundle or option picker makes shoppers ask more |

The decision lists every guardrail with its `pWorse` (its p-value is 1 − `pWorse`) in `decision.guardrails`, the α it used in `decision.alpha`, and a
plain-language line in `decision.reasons`, e.g.
`Shoppers asking about the product A 11.0% → B 0.0%: p = 9.8e-4 < 0.025 (McNemar exact on 100 twin pairs: B better in 11, A in 0)`.

**Kept for the dashboard.** The top-level `lift`, `pBetter`, `pValue`, `pBetterUnpaired` and `paired` are still about
CVR, as before; `primary` names the metric that decided. Per arm (`ArmMetrics`): `sessions`, `views`, `clicks`,
`addToCarts`, `buys`, `revenue`, `ctr`, `cvr`, `aov`, `questionsAsked` (all `ask` events) and `revenuePerSession`.

Why twins help: in a pair, both shoppers have the same preferences and the same random draws, so a pair can only
differ because of the page. Pairs that behave the same in both arms carry no information and drop out. In the W04
run below, 11 A twins asked and no B twin did: p = 0.001. Real traffic has no twins, so it uses the independent-arms
tests, which need more shoppers to see the same effect.

### 6. After the decision

Emitted in this order: `abtest.experiment.evaluated` (every evaluation, with `final`), then, if final,
`abtest.experiment.decided`:

- **store**: on `promote`, applies the patches to the current live store → a new version (`v1`, …) →
  `store.version.created`. New shoppers outside any test now get the changed page.
- **agent**: unlocks the product, resets its question counts, and records the attempt (proposal, experiment,
  outcome, patch types) for that (product, topic). Then it counts the questions held during the test that are about
  the page now live: arm B's if promoted, otherwise arm A's (questions from shoppers outside the test saw the live
  page, so they count as A). Later questions from the losing arm are ignored. If 5 customers still ask, a new loop
  starts right away and its diagnosis sees the earlier attempts (`GET /api/agent/history`).
- **abtest**: starts the next queued test, if any.

---

## What is stored, and where

| Data | Where | Survives a restart? |
|---|---|---|
| Experiments (`Experiment` objects) | `AbtestService.experiments` (memory) | **No** |
| Arm A / B store snapshots | `AbtestService.views` (memory) | No |
| Arm assignments, twin pairing | `AbtestService.arms`, `.pairs` (memory) | No |
| **Shopper events** | `TrackingService` memory **and** `state/shop-events.jsonl` (`SHLOOP_STATE_DIR`) | **Yes** (reloaded on start) |
| Store versions | `StoreService` (memory) | No |
| Held questions, attempt history | `AgentService` (memory) | No |
| Pipeline event log | `EventLogService` (memory), `GET /api/events` | No |

An experiment after it closes: the run from the Demo section (`npm run simulate -- --buyers 100 --product W04 --twins
--seed 7` against the description fix, keyword rules, empty events table), trimmed:

```json
{
  "id": "exp_33e6dc_001", "status": "promoted", "kind": "clarity", "targets": ["W04"],
  "threshold": 100, "buyersPerArm": { "A": 100, "B": 100 }, "evaluations": 1,
  "controlVersionId": "v0", "startedAt": "…", "finishedAt": "…",
  "proposal": { "id": "prop_manual_W04_description", "patches": [{ "type": "update_content", "target": "product:W04", "payload": { "field": "description", "value": "… Sizes S to XL: pick by waist, and between sizes take the bigger size. Machine wash cold; no tumble dryer." } }], … },
  "result": {
    "a": { "arm": "A", "sessions": 100, "buys": 6, "revenue": 294, "cvr": 0.06, "questionsAsked": 11, "revenuePerSession": 2.94, … },
    "b": { "arm": "B", "sessions": 100, "buys": 27, "revenue": 1235, "cvr": 0.23, "questionsAsked": 1, "revenuePerSession": 12.35, … },
    "kind": "clarity", "primary": "question_rate",
    "tests": {
      "question_rate": { "a": 0.11, "b": 0, "better": "lower", "method": "mcnemar_exact", "pValue": 0.00098, "pBetter": 1,
                         "discordant": { "bWins": 11, "aWins": 0 }, … },
      "cvr": { "a": 0.06, "b": 0.23, "better": "higher", "method": "mcnemar_exact", "pValue": 0.000015, "discordant": { "bWins": 17, "aWins": 0 }, … },
      "revenue_per_session": { "a": 2.94, "b": 12.35, "better": "higher", "method": "welch_z", "pValue": 0.0003, … }
    },
    "metric": "cvr", "lift": 2.833, "pBetter": 1, "pBetterUnpaired": 0.9997, "pValue": 0.00064,
    "paired": { "pairs": 100, "bOnly": 17, "aOnly": 0, "both": 6, "neither": 77, "pBetter": 1 }
  },
  "decision": {
    "outcome": "promote", "alpha": 0.025,
    "reasons": ["Shoppers asking about the product A 11.0% → B 0.0%: p = 9.8e-4 < 0.025 (McNemar exact on 100 twin pairs: B better in 11, A in 0), P(B better) = 1.000"],
    "guardrails": [
      { "metric": "cvr", "margin": 0.02, "relative": false, "pWorse": 0.00005, "breached": false },
      { "metric": "revenue_per_session", "margin": 0.02, "relative": true, "pWorse": 0.00014, "breached": false }
    ]
  }
}
```

A's 11 questions came from 11 shoppers. B's one question was about a bundle price, so it doesn't count for a clarity
test (`question_rate.b` is 0). Conversion also rises (6% → 23%): in A, shoppers whose size or care question goes
unanswered often leave; in B the description answers it.

Rows of `state/shop-events.jsonl` from that run (a question in arm A, a purchase in arm B):

```json
{"id":"exp_33e6dc_001_A_s7-buyer_0097_2","sessionId":"exp_33e6dc_001_A_s7-buyer_0097","personaId":"unsure_buyer","buyerId":"s7-buyer_0097","pairId":"s7-buyer_0097","buyerType":"unsure_buyer","experimentId":"exp_33e6dc_001","arm":"A","type":"ask","productId":"W04","value":0,"at":"…","source":"simulator","reason":"unclear:size","text":"The description doesn't mention sizing. Which size should I get for Fleece-lined Leggings?"}
{"id":"exp_33e6dc_001_B_s7-buyer_0099_twin_3","sessionId":"exp_33e6dc_001_B_s7-buyer_0099_twin","personaId":"simple_buyer","buyerId":"s7-buyer_0099_twin","pairId":"s7-buyer_0099","buyerType":"simple_buyer","experimentId":"exp_33e6dc_001","arm":"B","type":"buy","productId":"W04","value":49,"at":"…","source":"simulator","reason":"W04 only"}
```

---

## Frontend

### Calls

| Call | Used for |
|---|---|
| `GET /api/experiments` | Every test with its status, progress (`buyersPerArm` / `threshold`) and, once evaluated, `result` and `decision` |
| `GET /api/experiments/:id/events` | Only for tests **without** a result yet: the dashboard computes interim numbers itself |
| `GET /api/store/products` | Product names and prices for the cards |

The dashboard never calls `assign` or the arm store: those are for shoppers.

### Pages

| Page | What it shows | Refresh |
|---|---|---|
| **A/B tests** (`/experiments`) | "Running now" (queued, running, evaluating) and "Past tests": product, what changed, bought A vs B, status | Every 2 s |
| **Test detail** (`/experiments/:id`) | `TestCard`: both versions side by side, bought / revenue / conversion per version, bars, the verdict with P(B better) on **conversion** (even for a clarity test, see known issues), the twin line, the decision's reasons, and a progress bar while running | Once on load (reload the page to update) |
| **Product detail** | "● Under A/B test" tag and the running test's card; past tests below | Once on load |
| **Products** | An "A/B test" tag on products with a running test | Once on load |

### Numbers while a test is running vs after it closes

- **Running, before the first evaluation** (`result` is null): the card fetches the test's events and computes
  per-arm numbers in the browser (`web/lib/experiments.ts → armMetrics`, `chanceBBetter`), worded "So far, version
  B…" with "numbers will move". These are **estimates** and differ from the server's in three ways: they include shoppers who
  haven't finished, revenue uses the catalog price instead of the event's value, and the chance uses the independent
  arms (never the twins). The progress bar does use the server's `buyersPerArm` and `threshold`.
- **Evaluated**: the card shows the server's `result` and `decision`. After a first "hold" the result is shown as
  interim while the test keeps running.

### Fixture mode

`npm run dev:web:fixtures` shows demo experiments from `web/lib/demo/experiments.ts`, with no server.

---

## Configuration

| Setting | Default | Effect |
|---|---|---|
| `SHLOOP_BUYERS_PER_ARM` | 100 | Finished shoppers per arm before the first evaluation (the second is at 2×) |
| `rules.json → decision.alpha` | 0.05 | Overall significance for promote, demote and guardrails, split across the 2 looks (0.025 each) |
| `rules.json → decision.reject.p_worse_min` | 0.8 | Only used for comparisons without per-metric tests (the fake) |
| `rules.json → decision.promote.p_better_min` | 0.95 | Only used for comparisons without per-metric tests (the fake) |
| `SHLOOP_THRESHOLD` | 5 | Distinct customers before the agent proposes (starts a test) |
| `SHLOOP_STATE_DIR` | `state/` | Where `shop-events.jsonl` lives |
| `SOCLAAS_API_KEY`, `SHLOOP_MODEL` | unset, `x-test-2` | A SoCLaaS key enables model judging on the server. Without a key, the judge uses keyword rules. |
| `npm run simulate -- --buyers --product --twins --seed --batch` | 100, any, off, 42, 25 | Shoppers to send; one landing product; twin pairs; who they are (same seed = same people); per POST (50 at most: 100 kB JSON limit) |
| `npm run simulate -- --mix --forever --every` | normal mix, off, 2 | Shopper-type weights (`budget_buyer=70,…`); live traffic until Ctrl+C; seconds between rounds |

## Demo

A fix that works (a description fix set up by hand, since the agent's proposer still writes a TODO FAQ):

```bash
npm run dev
curl -X POST localhost:3000/api/experiments -H 'content-type: application/json' -d '{"proposal": {
  "id": "prop_manual_W04_description", "diagnosisId": "manual", "hypothesis": "Sizing and care in the description answer what W04 shoppers ask",
  "createdAt": "2026-12-04T10:00:00Z",
  "patches": [{ "id": "patch_manual_W04", "type": "update_content", "target": "product:W04", "sourceRefs": ["catalog:W04.size_rule", "catalog:W04.care"],
    "payload": { "field": "description", "value": "Soft fleece inside, smooth outside, high waist. Wear under jeans or on their own with a long top. Sizes S to XL: pick by waist, and between sizes take the bigger size. Machine wash cold; no tumble dryer." } }] }}'
npm run simulate -- --buyers 100 --product W04 --twins --seed 7    # → promoted: 11% of A asked, none of B (p = 0.001)
```

The agent's own loop (today it ends `held`, because a TODO FAQ isn't read by shoppers):

```bash
npm run simulate -- --buyers 60 --product W01 --seed 3              # questions → the agent starts a test on W01
npm run simulate -- --buyers 200 --product W01 --twins --seed 5     # → hold at 100, held at 200; shoppers still ask → attempt 2
```

### Try each kind of change: four scenario scripts

Each script skips the agent (no diagnose, propose or validate): it creates a test from a hand-written proposal, prints
what arm A and arm B show, sends twin shoppers in rounds of 50 pairs until the test decides, then prints every metric
(A vs B, p-value, the pairs that differ), the decision and its reasons, and whether the change went live. Code:
`server/scripts/ab/` (one file per scenario, shared runner `run-scenario.ts`). Mock data is marked in each file.

```bash
npm run ab:name          # 1. W04's name gains its sizes and care        → clarity test (question rate)
npm run ab:description   # 2. W01's description gains size, wool, care     → clarity test (question rate)
npm run ab:bundle        # 3. a new set B05: long johns + 2 crew socks, RM65 (RM83 separately) → conversion test
npm run ab:swap          # 4. B02 lets you swap its ankle socks for crew socks → conversion test
# options: --api http://localhost:3000 · --seed 7 · --pairs 50 (per round) · --rounds 6
```

What they give on a fresh server (default seeds). The page judge matters for the clarity tests (1, 2): keyword rules
pass any page that names sizes or washing, the model asks whether the shopper's question is really answered.

| Scenario | Keyword rules (after PR #15) | Model judging pages (4 Dec, before PR #15) |
|---|---|---|
| 1. Name | promoted at 100 pairs: question rate A 13% → B 0% (13 pairs, all for B), p = 0.0002 | held at 200 pairs: A 9.5% → B 9.5%. The name lists the sizes but not the fit, and leaves out "no tumble dryer" |
| 2. Description | promoted at 100 pairs: question rate A 13% → B 0%, p = 0.0002 | promoted at 100 pairs: A 13% → B 0%, p = 0.0002 |
| 3. New bundle | promoted at 100 pairs: conversion A 4% → B 12% (8 pairs, all for B), p = 0.008 | promoted (conversion then A 10% → B 17%) |
| 4. Swap option | hold at 100 (A 8% → B 12%, p = 0.13), promoted at 200: conversion A 9.5% → B 13.5% (8 pairs, all for B), p = 0.008 | promoted at 200 (conversion then A 11% → B 15%) |

The question rates don't depend on PR #15 (shoppers ask before they decide), so the model column for 1 and 2 still
holds. The conversion numbers for 3 and 4 with the model haven't been re-run since: with no replies, fewer arm-A
shoppers buy, as in the keyword column. Distribution over 200 seeds: [simulator.md](simulator.md#how-reliable-the-scenarios-are).

The model is asked the shopper's question as far as the catalog can answer it (`needQuestion` in
[needs.ts](../../server/src/abtest/logic/needs.ts)): W01, W02 and W05 record only which grades contain wool, so their
material question is "Does it contain wool?", not "What is it made of?" (no description could answer that without
inventing a fabric; scenario 2 ended at 5% before this).

Scenarios 3 and 4 use a deals-campaign mix (70% budget buyers): with the normal mix the effect is too small to detect.
The swap is free in scenario 4 (a merchant-approved promotion): at the rules' listed +RM2 a pair the set costs RM73,
above most budget buyers' budget, and conversion barely moves. Tests live in the server's memory; a script refuses to
start if a running test already takes its shoppers: restart the server. That happens after most runs: questions asked
during a test are held, and when it ends the agent counts them and starts its own test on the product (a TODO FAQ), as
in the real loop. So restart the server between scenarios on the same product.

To check store versioning end to end, run `npm run ab:versions` on a fresh server
([versioning.ts](../../server/scripts/ab/versioning.ts)). It promotes the bundle (v1) and the swap (v2), runs a test
that can only end `held` (an FAQ on W03, which shoppers don't read), rolls back to v1, then promotes W01's description.
It prints a ✓/✗ line per check and exits 1 if any fails. On 4 Dec it found two bugs, both fixed; it now passes all 49
checks (versions v1 ← v0 · v2 ← v1 · v3 ← v1):

| Bug | Fix |
|---|---|
| Rollback only handled `v0`: rolling back to v1 did nothing and still answered 201, so the next promotion built on v2 and brought the rolled-back swap back | `StoreService.rollback` rebuilds the version from the base by replaying it and its parents (`store/logic/versions.ts`); an unknown id is a 404. Later versions stay in the history; the next one gets a new id and is built on the version rolled back to |
| A bundle or option test locks only the bundle (B02), but its shoppers land on and ask about the items (W04). Their questions counted at once, so the agent started a second test on W04 mid-test, from the old version, competing for the same shoppers | The agent holds every question from a shopper inside a running test, whatever product it is about, and counts the live arm's once the test ends. The store's listener now runs first on `abtest.experiment.decided`, so a test the agent starts then copies the new version |

### Live traffic

Or leave traffic running, like a shop that is always open, and watch the loop go round on its own:

```bash
npm run simulate -- --forever --every 2 --product W01 --twins       # Ctrl+C to stop
```

Each round sends `--batch` (25) new shoppers (the seed moves on by one per round, so nobody is replayed), then waits
`--every` seconds. It prints one line per round (events, questions, live version, running tests with buyers per arm)
and a test's full line whenever it starts or changes status. If the server is down or restarting, the round fails and
the next one tries again. Ctrl+C finishes the current round and prints the totals; a second Ctrl+C quits at once. A
seeded one-shot run (no `--forever`) stays the way to reproduce a result.

Watch **A/B tests** in the dashboard while the traffic runs. For clean overview numbers, start from an empty events table
(`curl -X DELETE localhost:3000/api/tracking/events`).

## Known issues and limits

| Issue | Effect | Workaround / fix |
|---|---|---|
| Everything except the events table is in memory | A restart loses tests, assignments, store versions and the agent's history (old events stay in the table but can't match a new test: ids differ per start) | Fine for the demo; empty the table before a demo for clean dashboard numbers (`DELETE /api/tracking/events`); a database later |
| Arm snapshots are taken at the start | If another product's test is promoted meanwhile, both arms keep showing the old version of that other product | Rare with one test per product; could re-snapshot on `store.version.created` |
| No time limit | A test without enough traffic stays `running` | Add a deadline that closes it as `held` |
| Per-segment guardrail (`completion_by_segment`) not implemented | A change that helps most shoppers but hurts one buyer type can still win | Split by `buyerType` in `analytics/logic` |
| The agent proposes an FAQ with "TODO" text, for every topic | Shoppers don't read FAQs, so every test the agent starts ends `held`; bundle topics never get a bundle test | The proposer should patch the description (`update_content`) from the catalog, and propose bundles for bundle topics (Brian, `agent/logic/propose.ts`) |
| Shoppers understand swap options (`slots` groups naming items) but not other options | A `single` option test (colour, style, grade) shows no difference | Teach `basketOptions` about wishes for a colour, style or grade (`abtest/logic/buyers.ts`) |
| One need per shopper; keyword rules are strict and English-only | Without a model key, a description that answers in other words ("snug, go up one") doesn't count | Set `SOCLAAS_API_KEY` on the server for the model judge |
| Live questions have no `reason` | In a clarity test on real traffic, bundle questions about the same product also count (equally in both arms: less power, no bias) | Tag questions with the agent's topic before they reach the events table |
| The dashboard still headlines CVR | For a clarity test the card's "chance B is better" is about conversion; the real verdict is in the reasons | Show `result.tests[result.primary]` in `TestCard` (Wing Yi) |
| `update_bundle_components` isn't applied in arm B (`add_bundle` is) | A test that changes a set's contents would show the same page in both arms | Implement in `store/logic/apply-patches.ts` (Wing Yi) |
| Bundle and swap effects only show with bundle-minded traffic | With the normal mix (8% budget buyers) a new bundle changes under 1 purchase per 100 shoppers: tests end `held` | The scenarios use a deals-campaign mix (`--mix`); real traffic would come from the bundle's own promotion |
| Test detail page doesn't refresh itself | You reload to see progress there (the list page refreshes every 2 s) | Add the same 2 s refresh |
| A bundle test and a test on one of its items can run at once | The overlap check compares targets only (B05 vs W05), so both start; every W05 shopper goes to the older test and the other never gets traffic (and its product stays locked for the agent) | Count a bundle's items as its targets in `overlaps` (`abtest/logic/live.ts`) |
| The arm hash is only a parity | `hashArm` comes out as the parity of the odd-coded characters of `"<experimentId>:<id>"`: balanced, but a buyer lands in the same arm in tests 001 and 003 and the opposite one in 002, so tests aren't randomised independently | Mix the hash before taking the bit (e.g. a murmur finaliser) |
| The events table trusts the client | An event for an arm the shopper wasn't assigned, or with an `id` already stored, is accepted: one shopper can count in both arms, and re-sending a seed doubles revenue | Check `arm` against the assignment and reject duplicate ids (`tracking/`) |
| JSON body limit 100 kB | `--batch` above about 50 shoppers fails with 413; with `--forever` every round fails and retries | Raise the limit in `main.ts`, or keep `--batch` ≤ 50 |
| A torn last line in `shop-events.jsonl` | A crash mid-write leaves a partial line and the server won't start (JSON parse error) | Skip unreadable lines with a warning when loading (`tracking.service.ts`) |
| Malformed `POST /api/experiments` | Bad `patches` give 500 instead of 400; `patches: []` creates a test with no targets that never ends | Validate `proposal.patches` in the controller |
| `SHLOOP_BUYERS_PER_ARM` isn't checked | A typo (`100x`) makes the threshold NaN: no test is ever evaluated | Fail at start-up on a non-number |
| A failed model call is cached | If the model fails once for a (page, need), the keyword verdict is kept for the server's life, so arm A and arm B can be judged by different judges | Don't cache failures in `page-judge.service.ts` |
| An exception during evaluation | The test stays `evaluating` with its product locked | Wrap `evaluate()` so the test returns to `running` |
