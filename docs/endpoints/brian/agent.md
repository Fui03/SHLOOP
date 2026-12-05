# Agent: `/api/agent`

Customer conversations come in and get tagged. Once enough different customers raise the same problem about a
product, the agent reads their conversations, diagnoses the gap with the merchant's rules in mind, writes one fix,
and validates it. Code: `server/src/agent/`.

## The loop

```
conversation ──tag (model)──▶ (product, topic) pairs ──count distinct customers──▶ 5th customer on a pair
  ──▶ diagnose (model): whole conversations + product page + merchant rules + earlier attempts → fix
  ──▶ propose (model writes words; code computes prices) → patches
  ──▶ validate (rules.json, no model) ──▶ merchant-rules check (model, can only block)
  ──▶ agent.proposal.validated | needs_approval | rejected
```

**Topics the agent acts on** (contract ids, `logic/tagger.ts → AGENT_TOPICS`), each with its usual fix:

| Topic | Customers… | Usual fix | Patch |
|---|---|---|---|
| `product_name_misleading` | expect something else from the name ("Layer Duo Light = light colour?") | `rename` | `update_content { field: "name" }` |
| `product_description_misleading` | ask what the page should already say (size, fit, care, warmth) | `rewrite_description` | `update_content { field: "description" }` |
| `bundle_swap` | want to add to or swap something inside a bundle (an item, a colour, a grade) | `add_swap_option` | `add_option_group` (`type: "slots"`) on the bundle |
| `bundle_offer` | want separate items together at a set price | `new_bundle` | `add_bundle { id, name, items, price }` |
| `none` | order status, promos, policies, items not sold, thanks | no action | — |

`policy_misleading` and `item_not_found` stay in the contract for the answer key and older data; the tagger files
those conversations under `none`.

**Tagging reads the whole conversation.** One model call per conversation (staff replies included) returns one
`(product, topic)` pair per problem, so one conversation can count towards several products. Each pair counts the
customer once. Ids the catalog doesn't know are dropped.

**Diagnose** gets: the trigger, the product's page and catalog facts (and the items inside a bundle), the other
catalog items, the merchant's rules, earlier attempts on this pair, and up to 12 of the conversations behind it. It
answers with a root cause, evidence (quotes checked against the conversations), reasoning steps, and **one fix**. The
fix is usually the topic's own, but the merchant's rules come first: if "Knee-High Socks (W08) are never sold inside a
bundle" and customers ask to swap them into the Legs Warm Set, the agent rewrites the set's description instead.

**Propose:** the model writes only words (a name, a description, labels, which items or colours). Code builds the
patches and every price, from the catalog and `rules.json`:
- **Item swap** in a bundle slot: costs the base-price difference (never below 0).
- **Colour, grade or style choice** in a slot:
  - when the bundle has an `option_rules` entry: its listed surcharge, and values it doesn't list are dropped;
  - otherwise: the item's grade-price difference, or 0 for a colour or style.
- **New bundle:** the sum of its items less `bundles.max_discount_pct`.
- Unavailable values (e.g. Ultra Warm) are never offered.

**Validate** (`logic/validate.ts`, no model):
- **`fail`:**
  - unknown product, or empty or "TODO" text;
  - a banned claim from `claims.rules` (allowed inside "not …" or an allowed form such as "not waterproof");
  - an unavailable value;
  - a price in the text that isn't a catalog price ("RM85");
  - an option value the seller doesn't allow, or a surcharge outside the rule's range;
  - a bad bundle: unknown or bundle items, over `max_items`, or below its minimum price.
- **`needs_approval`:**
  - a surcharge inside the range but not the listed one;
  - `add_bundle`, `update_bundle_components`, `draft_policy`.

It matches all 20 `data/fixtures/patches/winter_*` cases (a unit test checks them).

**Merchant-rules check** (`logic/rule-check.ts`): the model reads the merchant's markdown and the patches. A broken
rule → `fail` (the rule is quoted). If the check itself fails, the proposal goes to `needs_approval`. It never passes
something the validator failed.

**Without a model** (no `SOCLAAS_API_KEY`, tests, or a failed call):
- keyword tags per customer message;
- a description fix that appends the catalog's own facts ("Fit: … Sizing: … Care: …");
- no change for the other topics.

Settings:
- `SHLOOP_THRESHOLD`: distinct customers per pair, default 5.
- `SHLOOP_AGENT_CONCURRENCY`: model calls at once, default 6.

## `POST /api/agent/messages`: one message

**Body:** `Message`, plus optional `from: "customer" | "staff"` (default customer). Messages with the same
`enquiryId` form one conversation; each customer message re-tags the whole conversation so far, and a staff message
is only kept as context.

| Field | Type | Notes |
|---|---|---|
| `id` | string | e.g. `eq_001_001` |
| `enquiryId` | string | The conversation |
| `customerId` | string | Distinct customers are what count towards the threshold |
| `productId` | string \| null | The product the message is about, if any |
| `text` | string | |
| `at` | ISO string | |
| `from` | `customer` \| `staff` | optional |
| `experimentId`, `arm`, `source` | optional | Set when the question came from a shopper in the events table |

**Response `201`:** the first `TagResult` of the conversation's pairs: `{ messageId, productId, topic, confidence }`.

## `POST /api/agent/enquiries`: whole conversations (replays)

**Body:** one enquiry, a list, or `{ enquiries: [...] }`, in the `data/packs/<pack>/seed/enquiries.json` shape
(`{ id, customerId, messages: [{ id, from, text, productId, at }] }`). Each is tagged once, and counted against its
last customer message. The response waits until the loops these conversations started have finished.

**Response `201`:** `{ tagged: { enquiryId, tags: { productId, topic, confidence, messageId, quote? }[], by: "llm" | "keywords" }[] }`

`GET /api/agent/enquiries/:id/tags` returns the same for one conversation.

**Questions also come from shoppers:** every `ask` event in the events table reaches the agent as a `Message`
(with `experimentId`, `arm` and `source` set). While a product is in an A/B test its questions are **held**, not
counted, so a second loop can't start mid-test. When the test closes, the counts for that product start again from
zero, and the held questions about the page that is now live (arm B if promoted, otherwise arm A; questions from
outside the test count as arm A) are counted. If buyers still ask after a fix, a new loop starts, and its diagnosis
sees the earlier attempts (`GET /api/agent/history`). Late questions from the losing arm of a closed test are ignored.

A (product, topic) pair triggers once, then waits: its count starts again from zero when its A/B test ends, or right
away when its proposal is rejected (the rejection is kept as an attempt, so the next loop sees why it failed). A
proposal waiting for approval keeps the pair waiting.

## `GET / PUT /api/agent/merchant-rules`: the merchant's rules

The merchant writes their rules in markdown: what may never be in a bundle, words never to use, what to keep short.
The default is `data/packs/<pack>/merchant-rules.md`. `PUT { "markdown": "…" }` replaces it for every loop from now
on, and saves it to `<SHLOOP_STATE_DIR>/merchant-rules.md` (kept across restarts).

**Response `200`:** `{ markdown, file }` (`file` is `null` while the pack's default is in use).

## `GET /api/agent/topics`: what buyers are asking

**Response `200`:** `{ productId, topic, customers }[]` (`productId` is `null` for store-wide questions).

```json
[{ "productId": "B01", "topic": "bundle_swap", "customers": 5 }]
```

## `GET /api/agent/proposals`: proposals, verdicts and the reasoning behind them

**Response `200`:** `{ proposal, verdict, diagnosis, plan, writtenBy }[]`

- `proposal`: `{ id, diagnosisId, hypothesis, patches: Patch[], createdAt }`
- `verdict`: `{ proposalId, status: "pass" | "fail" | "needs_approval", violations: string[] }` (for
  `needs_approval`, `violations` says what the merchant decides)
- `diagnosis`: `{ id, triggerId, rootCause, evidence: { messageId, quote }[], reasoning: string[] }`
- `plan`: `{ action, productId, productIds, why, by: "llm" | "rules" }`
- `writtenBy`: `"llm"` | `"rules"` (missing when no fix was written)

## `GET /api/agent/history`: earlier fixes and how they ended

**Response `200`:** `{ productId, topic, attempts: { proposalId, experimentId, outcome, patchTypes, violations? }[] }[]`

```json
[{ "productId": "W04", "topic": "product_description_misleading",
   "attempts": [{ "proposalId": "prop_diag_trg_W04_product_description_misleading_1", "experimentId": "exp_3f9a1c_001",
                  "outcome": "hold", "patchTypes": ["update_content"] }] }]
```

`outcome` is the final decision: `promote`, `demote`, or `hold` for a test that closed as `held`; or `rejected` when the
validator, the merchant-rules check, or the agent itself (no change possible) turned the proposal down
(`experimentId` is `null` and `violations` says why).

## `POST /api/agent/proposals/:id/approve`: the merchant approves

For a proposal whose verdict is `needs_approval`. It becomes `pass` and goes to A/B like any other.

| Path param | Example |
|---|---|
| `id` | `prop_diag_trg_B01_bundle_offer_1` |

**Response `201`:** `{ "ok": true }`. **`404`** `{ "message": "no proposal nope waiting for approval", … }` when the
id doesn't exist or isn't waiting for approval.
