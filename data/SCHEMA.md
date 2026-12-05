# Data contracts

> **The app loads the simplified seed** (`packs/<pack>/seed/`), whose shapes are the app's contracts (`server/src/contracts/seed.ts`, reference in `docs/endpoints/wei-jin/contracts.md`). This file describes the rich packs the seed is built from.

These are the shapes of every file in this dataset folder. They extend the contracts in the team plan (section 5.6). The changes only add things; nothing is renamed. Where this file and the plan disagree, use this file.

## Folder layout

```
./
  packs/<pack>/            AGENT-VISIBLE store pack (winter = main; cake; clothing)
    store.json             store profile: hours, channels, team, pickup, traffic profile
    catalog.json           products, flavours or size chart, store_page, categories (v1 storefront)
    policies.json          policies with ids, cited by patches as policy:<id>
    rules.json             merchant rules; ONLY the validator, simulator and decision code read this
    calendar.json          dated events (launches, holidays, promos) and weekly themes
    enquiries.json         customer chat threads (multi-turn)
    signals.json           one Signal per thread (customer text plus staff replies), for Observe and Diagnose
    events.json            daily funnel: site_daily and product_daily
    orders.json            orders (cake/clothing: website; winter: website + marketplace + WhatsApp, full lifecycle)
    reviews.json           winter only: product reviews linked to orders
    personas.json          simulated shopper templates (written blind to the planned fixes)
    heldout.json           held-out shopper tasks the agent never sees
  _truth/<pack>/           GROUND TRUTH: never load into an agent prompt
    enquiry_labels.json    per-thread labels (topic, asks, preventability, if-fixed outcome)
    resolution_matchers.json, effects.json, topic_spec.json, plan_stats.json, scenarios.json
  fixtures/                test patches for the validator and applyPatches (not agent input)
  tools/                   generator scripts (seeded and reproducible)
  _build/                  intermediate files
```

A pack loader should read a whitelist: `store, catalog, policies, rules, calendar, enquiries, signals, events, orders, personas, heldout` (plus `reviews` for winter). Never glob the folder.

## Categories (Topic.category)

The vocabulary is frozen: `info`, `option`, `bundle`, `findability`, `demand_gap`, `policy`, `policy_gap`, `none`.

- `policy` means a policy exists and only needs showing.
- `policy_gap` means no policy exists, so the agent asks the merchant to write one.
- `none` means noise the agent must not act on (order status, fee complaints, promo glitches and so on).

`rules.routing` maps each category to `store_change`, `merchant_inbox` or `no_action`. Code enforces it, not the LLM.

## catalog.json

```ts
Catalog = {
  store_id: string; currency: "MYR"; notes: string[];
  store_page: Page;                       // store-wide FAQ, info blocks and notices; patch target "store"
  categories: { id; label; nav_position; page: { description; info_blocks: InfoBlock[]; notices: Notice[] } }[];
  flavours?: { id; name; single_slice_price: number|null; contains: string[]; description }[];  // cake only
  allergen_vocabulary?: Record<string,string>;                                                       // cake only
  size_chart?: { unit:"cm"; body_measurements: Record<Size,{bust,waist,hip,approx_weight_kg}>; general_tip; note }; // clothing only
  products: Product[];
}
Product = {
  id; slug; name; category; base_price: number; status: "active";
  page: Page & { title; subtitle; description; option_groups: OptionGroup[] };  // what v1 shows
  components?: { kind: "slices"|"cupcakes"; label; count: number; default: string[] };  // fixed contents (P01, P09)
  attributes: Record<string, any>;       // catalog facts: sizes{serves,...}, allergens{contains[],may_contain[]}, fit_note, size_rule, ...
  stock: { daily_capacity?; daily_order_limit?; unavailable_tokens?: string[]; restock?: Record<token,date> };
}
Page = { faq: FaqItem[]; info_blocks: InfoBlock[]; notices?: Notice[] }
OptionGroup =
  | { id; label; type: "single"; required: boolean; values: { id; label; surcharge: number; default?: boolean }[] }
  | { id; label; type: "slots"; component: "slices"; count: 6; required: boolean;
      default: string[] | null;            // prefilled slots (optional customise) or null (must pick all)
      values: { id; label; surcharge: number }[]; max_total_surcharge?: number }
InfoBlock = { id; title; rows?: { label; value }[]; text?: string; sourceRefs: SourceRef[] }
FaqItem   = { id; q; a; sourceRefs: SourceRef[] }
Notice    = { id; text; sourceRefs: SourceRef[] }
SourceRef = "policy:<POLICY_ID>"
          | "catalog:<PRODUCT_ID>"                       // the product as a whole (e.g. bundle items)
          | "catalog:<PRODUCT_ID>.components"            // default box contents
          | "catalog:<PRODUCT_ID>.attributes[.<path>]"   // catalog facts
          | "catalog:<PRODUCT_ID>.page.option_groups.<group_id>"   // existing option values and surcharges
          | "catalog:size_chart" | "catalog:flavours.<id>"
// Patch.sourceRefs and the payload's sourceRefs are merged; either may carry them.
```

**The slice-box swap (the hero patch)** is an `add_option_group` of `type: "slots"` on `product:P01`:

- **Variant B** (optional "Customize slices"): `required: false`, with `default` set to the six default flavours.
- **Variant A** (required picker): `required: true, default: null`, so the shopper must fill all six slots.

Surcharges apply per slot, per box, multiplied by quantity.

**Simulator step costs for option groups.** `choose_option` on a `slots` group sets one slot per action. With `default: null`, all 6 slots must be set (6 actions). With a prefilled default, the shopper spends one action per slot they change. `add_to_cart` is blocked until every required group is filled. A `single` group costs one action to change, and a required single group with no default blocks `add_to_cart` until it is chosen.

## Patches

```ts
Patch = { id; type: PatchType; target: "store" | `product:${id}` | `category:${id}`; payload: any; sourceRefs: SourceRef[] }
PatchType = "update_content" | "add_info_block" | "add_faq" | "add_option_group" | "add_bundle"  // + add_notice, add_filter, add_collection (pitch only)
update_content.payload   = { field: "title"|"subtitle"|"description"; value: string }
add_info_block.payload   = InfoBlock
add_faq.payload          = FaqItem
add_option_group.payload = OptionGroup
add_bundle.payload       = { id; name; items: { product_id; quantity }[]; price: number }
```

The validator works through `rules.verdict_precedence`, `default_verdicts`, `claims.rules`, `source_fidelity` and `split_on_approval`. Every candidate goes through Experiment (`rules.autonomy.experiment_required`).

**Applying patches.**
- An `add_option_group` whose id already exists on the target replaces that group. Locked checks always compare against the v1 values.
- A candidate whose applied config equals the live config is skipped.
- The approval MerchantItem's payload is the full patch that would replace the group if approved.

```ts
Topic = { id; label; count; exampleIds: string[]; category; policyRefs?: string[] }   // policyRefs: existing policies that answer it
MerchantItem = { id; kind: "demand_gap"|"policy_gap"|"approval"; title;
                 evidence: { messageIds: string[]; counts: Record<string, number>; quotes?: { messageId; text }[] };
                 payload?: Patch | Patch[]; status: "open"|"approved"|"dismissed" }
```

`rules.routing` values are `store_change`, `store_change_with_approval`, `store_change_if_policy_exists_else_merchant_inbox`, `merchant_inbox` and `no_action`.

**As-of runs.** The pipeline passes `asOf` explicitly. Observe keeps only messages and replies with `at <= asOf`, so a thread can appear half-finished. Products whose `launched_on` is after `asOf` are hidden, and only policies valid on `asOf` may be cited.

## Cart lines and grader tokens

```ts
CartLine = { product_id; quantity; selections: Record<groupId, string | string[]> }   // slots group -> array of 6 flavour ids
```

The grader turns each line into a multiset of tokens. Tokens are summed over all cart lines and multiplied by line quantity. `must_include: {token: N}` means at least N; `must_exclude` means zero. The grader's `"<group_id>:<value_id>"` tokens are a different namespace from the rules token grammar (`flavour:<id>` there means any option value with that id).

- `"<group_id>:<value_id>"` for every single-choice selection, e.g. `size:9in` or `colour:sage`;
- `"contents:<id>"` for each item in the line's final contents. That's `components.default` with any slots selection applied, e.g. `contents:mango_passion`.

Persona goals are written in these tokens.

## signals.json and enquiries.json

```ts
Signal = { id; threadId; channel: "whatsapp"|"instagram"|"web_chat"; at; customerId; productId: string|null;
           text;                 // all customer messages, joined with newlines
           messageIds: string[]; // the ids of those messages, for citing evidence
           replies: { id; author; text }[] }   // staff replies, needed to see inconsistent answers (policy gaps)
Thread = { id; channel; started_at; last_message_at; entry_point: { source; page?; product_id?; via? };
           customer: { id; display_name; seen_before_in_inbox }; assigned_staff;
           messages: { id; from: "customer"|"staff"; author; at; text; kind?: "prefill"|"away_message" }[] }
```

Drop `prefill` and `away_message` messages before counting topics. Attachments show up as bracketed text, for example `[photo: ...]`.

## orders.json and events.json

```ts
Order = { id; placed_at; customer_id; channel:"website"; items: (CartLine & { name; unit_price; contents?: string[] })[];
          adjustments: { type:"swap_top_up"; amount; paid_via }[]; remarks: string|null;
          fulfilment: { method:"delivery"|"self_pickup"; date; zone:"A"|"B"|null; area; slot };   // cake
          subtotal; delivery_fee; adjustments_total; total; payment_method;
          status: "completed"|"completed_with_issue"|"refunded"|"cancelled_refunded"|"payment_failed"; notes? }
// clothing orders have ship_to_state, shipping_fee, discount, discount_code and exchange {from_size,to_size,...} instead of fulfilment
Events = { site_daily: { date; sessions; product_page_views; chat_opens; sessions_with_add_to_cart; checkouts_started; orders; revenue_myr }[];
           product_daily: { date; product_id; views; chat_opens; add_to_cart; orders_containing; units_sold;
                            sold_out_at?; views_while_sold_out?; notify_me_clicks? }[] }
```

## personas.json and heldout.json (P3's shopper simulation)

```ts
Personas = { store_id; schema_version: 1; info_keys: Record<string,string>; segments: { id; label; description; share }[]; personas: Persona[] }
Persona = {
  id; segment; name; description;
  landing: "store" | `product:${id}` | `category:${id}`;  // where this shopper enters the site
  weight: number;                                  // share of all site visitors (all weights sum to 1)
  goal: {
    type: "purchase" | "purchase_if_possible" | "browse";
    items: { product_id?; any_of_products?: string[]; quantity: number;
             must_include?: Record<token, number>; must_exclude?: token[] }[];
    fulfilment?: { method: "delivery"|"self_pickup"|"either"; area?: string; needed_by?: "same_day"|"next_day"|"in_2_days"|"this_week" };
    info_needed?: string[];        // info keys the shopper must learn (by reading the page or asking) before buying
    deal_breakers?: string[];      // e.g. "halal_certified=false", "contains:tree_nuts": if learned, they leave
    max_total_myr?: number; max_extra_over_base_myr?: number;
  };
  step_budget: number;             // actions before giving up; asking a question costs 3 steps
  ask_tendency: number;            // 0..1, chance to ask rather than look
  reading_patience: "low"|"medium"|"high";
  success: string;                 // plain-English statement of the grader rule
}
Heldout = { store_id; tasks: (Persona & { heldout_reason: string })[] }
```

**Info keys.** `personas.info_keys` maps each key to the SourceRef that reveals it. A shopper learns a key either by reading a page section (FAQ, info block or notice) whose sourceRefs include that ref (for keys with `<product_id>`, the product's own ref), or by asking a question (3 steps; the answer comes from catalog and policies). A shopper who would buy without having learned every `info_needed` key doesn't buy: the scripted policy reads or asks first. If a `deal_breaker` becomes known, the shopper leaves. `contains:<x>` means the product's contains list; `may_contain:<x>` must be written explicitly.

**Session time.** Each session runs at the persona's `session_time` if one is given (e.g. "Sat 16:00"), otherwise on a Tuesday at 11:00. `needed_by` is judged from that time.

The `purchase_if_possible` goal type works like this. "Possible" is judged against what the merchant can do (catalog plus rules plus policies: allowed option values, delivery zones, lead times, unavailable items), not against what the arm's page shows.

- If at least one product and fulfilment option satisfies the goal and none of its deal-breakers apply, success means buying it.
- Otherwise, success means leaving without buying. Leaving without asking is the best version.

This is how out-of-zone and strict-halal shoppers are scored. `browse` personas are left out of task completion but count towards the ask and abandon rates.

**Product fit (clothing segments).** `product_fit` is the goal product's `attributes.size_rule.between_sizes`: `smaller` (C01, C05, C07), `bigger` (C02, C03, C08) or `none` (C04, C06). Each `segment_by` dimension is tested separately.

**Sampling for an experiment.** Draw shoppers in proportion to `weight`, keeping only personas whose `landing` is on a page that at least one candidate in the run changes (the union of their footprints). A store-level patch keeps everyone. A product patch keeps that product, its category and `store` landers. Renormalise, and use that one seeded sample for control and every arm. Because the experiment only uses shoppers who would see the change, a small team of swap-seekers isn't drowned out by unrelated traffic.

## Winter pack (Kabus Travel Wear, the main demo): what differs

Everything above applies; these are the additions.

**Catalog.**
- `warmth_grades`: `{light|warm|extra|ultra: {label, rated_for, min_c, max_c, fabric}}`. Graded products carry `attributes.grade_prices` and a single-choice `grade` option group whose values have `price`.
- `colours`: id → label. `size_chart`: `tops_unisex`, `leggings_women`, `long_johns_men` (body chest/waist, height and weight bands), `gloves`, `socks`. Each product's `attributes.size_rule` says how to pick (`chart`, `default`, `between_sizes`, `height_note`).
- Bundles B01–B04: `components = { kind: "slots"; label; count; slots: { slot; product_id; grade?; style?; colour? }[]; item_total_if_bought_separately }`. `colour: "<chosen>"` means the page's colour option fills it.
- Stock: `stock.unavailable_tokens` (`grade:ultra`, `colour:beige+size:M`, ...) with `unavailable_from` and `restock` dates per token. A variant is unavailable on day *d* if `unavailable_from <= d < restock`.

**Bundle option groups (patches).** A `slots` group on a bundle uses either one shared `values` list (every slot takes the same values: B01 colours, B02 socks) or per-slot lists when slots differ (B03):
```ts
{ id; label; type: "slots"; component: "tops"|"socks"; count: 2; required: boolean;
  default: string[] | null;                                  // shared-values form
  values?: { id; label; surcharge }[];
  slots?: { slot; default: string|null; values: { id; label; surcharge }[] }[];   // per-slot form
  max_total_surcharge? }
```
Rules for each bundle are in `rules.option_rules` (`allowed_values` or `per_slot`).

**Grader tokens.** `"<group>:<value>"` for single choices (`size:M`, `grade:extra`, `colour:beige`, `style:footless`), and `"contents:<value>"` once per bundle slot of the final contents: B01 colours (default `contents:grey` ×2), B02 leggings style and sock types (default `contents:footed`, `contents:ankle` ×2), B03 grades (default `contents:warm`, `contents:light`).

**Signals and threads.** `channel` also takes `marketplace_chat`. `entry_point.source` also takes `marketplace_product_page` and `marketplace_shop_page`. A marketplace product card is a message with `kind: "prefill"` whose text starts with `[product card]`. The marketplace's automatic greeting is `kind: "away_message"`.

**Orders.**
```ts
Order = { id; channel: "website"|"marketplace"|"whatsapp_order"; placed_at; customer_id;
          items: { product_id; name; quantity; unit_price; selections: Record<group,string>;
                   contents?: { slot; product_id; grade?; style?; colour? }[];   // what was actually packed (bundles)
                   remark_honoured?: boolean }[];
          remarks: string|null;                          // the buyer's order notes
          adjustments: { type: "top_up"; amount; reason; paid_at: string|null }[];   // payment-link top-ups
          subtotal; discount; discount_code; shipping_method: "standard"|"express"|"pickup";
          ship_to: { state; town }; shipping_fee; adjustments_total; total; total_paid; currency; payment_method;
          status: "placed"|"processing"|"shipped"|"delivered"|"ready_for_pickup"|"collected"|"cancelled_refunded"|"cancelled_store_credit"|"payment_failed";
          timeline: { paid_at?; dispatched_at?; delivered_at?; ready_for_pickup_at?; collected_at?; cancelled_at?; payment_failed_at? };
          cancellation?: { reason_code; reason_text; resolution: "refund"|"store_credit" };
          exchange?: { requested_at; reason_code; reason_text; shop_error: boolean; status };
          return_request?: { requested_at; reason_text; status }; notes? }
```
Cancellation reason codes: `wont_arrive_in_time`, `trip_cancelled_or_postponed`, `ordered_wrong_variant`, `duplicate_order`, `changed_mind`, `price_elsewhere`. Exchange reason codes: `wrong_size`, `footed_heel_pull`, `wrong_colour_packed`, `itchy`, `defective`.

**Events.** `site_daily` has `website_orders`, `website_revenue_myr`, `of_which_whatsapp_orders`, `marketplace_orders`, `marketplace_revenue_myr` (the marketplace funnel itself isn't available). `product_daily` is the website funnel. `stock_flags` lists unavailable variants with dates.

**Reviews.**
```ts
Review = { id; order_id; product_id; channel: "website"|"marketplace"; posted_at; rating: 1|2|3|4|5; author; text }
```

**Labels.** Same shape as below, plus thread facts used to write the chat: `swaps: { slot; from; to }[]`, `size`, `top_up_myr`, `trip: { destination; flight_date; month; with; purpose; first_winter_trip }`, `staff_practice` (`notes_ok`|`top_up_link`|`singles_only`: how staff handled the bundle change), `staff_variant` (policy gap A–D), `verdict` (delivery timing: `safe`|`tight`|`too_late`), `stock_blocked`, `exchange_kind`, `demand_item`, `findability_item`, `correct_size`. `if_fixed` is `{ outcome; reason }`.

## _truth/<pack>/enquiry_labels.json

```ts
Label = { thread_id; date; week; topic; sub; category; resolvable_by; preventable_if_fixed;
          asks: { role:"primary"|"secondary"|"also"; topic; sub; category; key; preventable_if_fixed: boolean;
                  if_fixed: { outcome; reason } | null }[];
          products: string[]; swaps?; staff_variant?; party_size?; area?; zone?; correct_size?; ...;
          outcome; outcome_reason; linked_order_ids: string[]; entry_source; language_style; channel }
```

To simulate a timeline after a promotion:

1. Mark the asks whose `key` matches a live patch, using `resolution_matchers.json`.
2. The thread's main need is resolved if the primary ask is resolved and preventable, OR any `also` ask is resolved and preventable (`also` keys are alternatives for the same need). The thread disappears only if its main need is resolved and every `secondary` ask is resolved and preventable.
3. If it disappears and the primary ask's `if_fixed.outcome` is an ordered outcome, add a synthetic self-serve order: the linked order's items with the fix applied, or for no-order threads the requested items (for example a slice box with `labels.swaps`).
4. If the thread stays and its primary ask is resolved with `if_fixed` set, use that outcome instead.

`effects.json` gives assumed funnel multipliers for re-simulating `events.json`.
