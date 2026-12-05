# Self-Improving Store: synthetic dataset

Three Malaysian store packs for the hackathon demo:

- **`winter`** (**main demo**): Kabus Travel Wear, an online shop in Puchong selling thermals, leggings, socks and packable jackets to Malaysians flying somewhere cold. Six weeks, 19 Oct – 29 Nov 2026, ending right before the school-holiday travel rush. Its story is about **bundles customers want to customise** (colour, fit and warmth), told across chats, orders, cancellations, exchanges and reviews.
- **`cake`** (secondary): Kek Kita Bakehouse, a busy homestyle bakery in SS2, Petaling Jaya. Six weeks, 19 Oct – 29 Nov 2026.
- **`clothing`** (older, minimal): Benang Studio, a small KL modest-wear brand. Two weeks, 16 – 29 Nov 2026. Superseded by `winter` as the apparel pack; kept because it is small and simple.

Everything is synthetic, seeded and reproducible. The data is a **no-agent baseline**: the store never changes during the window, so the agent can be run on any time slice. Hidden labels describe what each chat would have looked like had a fix been live.

**Start here:** the pitch narrative, the week-by-week story and the expected agent behaviour for the main pack are in [`_truth/STORYLINE_WINTER.md`](_truth/STORYLINE_WINTER.md) (spoilers; keep out of agent prompts).

## The seed: what the app loads (`packs/<pack>/seed/`, team schema of 4 Dec)

The app starts from a **simplified seed** built from the rich packs below. It follows the team doc's tables (Store, Products, Policies, Enquiries + Messages, Events) and three assumptions:
- **Inventory is unlimited:** nothing is ever sold out. Winter's Ultra Warm grade simply isn't on sale until mid-January.
- **No orders table:** a purchase is a `buy` event.
- **No refunds:** refund, cancellation and exchange chats were removed.

Types: `server/src/contracts/seed.ts` in the app repo. Field-by-field reference: `docs/endpoints/wei-jin/contracts.md`.

| File | Winter (Kabus Travel Wear) | Cake (Kek Kita Bakehouse) |
|---|---|---|
| `store.json` | id, name, location, description | same |
| `products.json` | 18 products (4 bundles with `components`), `options` with grade prices | 14 products (slice box and cupcake box with `components`) |
| `policies.json` | 15 policies | 13 policies |
| `enquiries.json` | 1,080 full conversations (6,874 customer + staff messages), `topic: null` | 1,412 conversations (8,991 messages) |
| `events.jsonl` | 38,174 events from 13,992 visits: CTR 0.46, conversion 2.4%, cart abandonment 70%, asks 0.8% of visits | 11,923 events from 7,033 visits: CTR 0.48, conversion 3.7% |
| `personas.json`, `heldout.json` | 31 LLM-buyer personas with tasks (12 segments); 15 held-out buyers | 30 personas (10 segments); 15 held-out buyers |

**Topics** (the team's six plus `none`) are hidden in `_truth/<pack>/seed_labels.json`.

| Topic | Winter | Cake |
|---|---|---|
| `bundle_swap` | 356 | 509 |
| `product_description_misleading` | 322 | 219 |
| `policy_misleading` | 114 | 324 |
| `product_name_misleading` | 55 | 63 |
| `item_not_found` | 52 | 75 |
| `bundle_offer` | 26 | 38 |
| `none` | 155 | 184 |

Every topic has at least one (product, topic) pair asked about by 5 or more different customers, which is the agent's threshold.

**Blind check:** independent judges, who never saw the labels, tagged a stratified sample of 63 conversations per store with the team's topics.

| | Winter | Cake |
|---|---|---|
| Judge picks our topic | 94% | 91% |
| Our topic in the judge's top two | 100% | 98% |
| Realism (1–10) | 7.8 | 7.7 |

The misses are genuinely borderline, for example "will it arrive before my flight" read as order status, or halal read as a product question. No line breaks the no-stock or no-refund rules.

**How the seed was made:**
1. **Conversations:** the rich pack's chats, minus the removed ones. 400+ lines that implied stock-outs or refunds were minimally reworded by AI writers, each batch checked by a reviewer, plus a rule-based pass for Malay "kalau stok ada"-style caveats.
2. **New chats:** 53 "product name misleading" chats were added, for example "Head-to-Toe set got jacket?", "Layer Duo Light = light colour?" and "Party Pack is food ah?".
3. **Events:** a 10% sample of website visitors, drawn from the daily funnel and the real orders (buy values are what was paid per line, after discounts).
   - Only sampled visitors who chatted have an `ask` event, linked to their enquiry, so the ask rate matches real traffic.
   - Enquiries themselves are complete.
4. **Personas:** converted from the blind-written personas (22 per store) and extended to 30–31. Each conversion was checked by a reviewer who also never saw the planned fixes.

Rebuild:

```bash
python3 -I tools/build_seed.py plan all     # choose removals, lines to reword, new-chat briefs
# AI writers + reviewers fill _build/seed/<pack>/written/ (rewrites, name_chats.json, personas.json)
python3 -I tools/fix_seed_hedges.py           # rule-based pass for caveats the AI pass missed
python3 -I tools/build_seed.py build all    # write packs/<pack>/seed/ and _truth/<pack>/seed_labels.json
python3 -I tools/check_seed.py all          # contracts, assumptions, links, funnel; exits 1 on any failure
```

## Main pack at a glance (`packs/winter/`)

| File | Contents |
|---|---|
| `store.json` | Profile, team (Joanne, Aiman, Kavitha), hours, chat and sales channels, pickup, traffic profile |
| `catalog.json` | 4 bundles (B01 Thermal Duo, B02 Legs Warm Set, B03 Layer Duo, B04 Head-to-Toe) + 14 items; warmth grades; size charts; dated stock outages |
| `policies.json` | 15 policies (shipping, express, pickup, payment, exchange, faulty items, warmth ratings, destination guide, hand warmers, care, group orders, chat hours, Deepavali, 11.11, Black Friday). Deliberately **no** policy for cancelling or changing a paid order |
| `rules.json` | Validator/simulator/decision rules: bundle option rules and surcharges, Ultra Warm unavailable, approvals, claims guardrails (warmth guarantees, "waterproof", airline rules). **Never show to Propose** |
| `calendar.json` | Weekly themes and dated events (creator reel 4 Nov, beige sell-out 6 Nov, Deepavali, 11.11, courier backlog, Black Friday) |
| `enquiries.json`, `signals.json` | 1,171 multi-turn chats (WhatsApp, marketplace chat, Instagram, website chat) in Manglish, English, BM, BM–English and Chinese–English mixes |
| `orders.json` | 5,132 orders across website, marketplace and WhatsApp payment links, with what each bundle actually contained, order notes, top-ups, shipping, timeline, cancellations (239), exchanges (194) |
| `reviews.json` | Product reviews (1–5★) linked to orders |
| `events.json` | 42 days of website funnel per product, marketplace order counts, stock flags |
| `personas.json`, `heldout.json` | Simulated shoppers and held-out tasks, written by an agent blinded to the planned fixes, then independently reviewed |

Hidden truth for it is in `_truth/winter/` (labels, matchers, effects, scenarios, stats) and 20 validator test patches are in `fixtures/patches/winter_*.json`.

## Cake and clothing packs (`packs/<pack>/`, safe to give the agent)

| File | Cake | Clothing | Notes |
|---|---|---|---|
| `store.json` | ✓ | ✓ | Profile, hours, channels, team, pickup, traffic profile |
| `catalog.json` | 14 products, 10 flavours | 8 products, size chart | `page` is the v1 storefront; `attributes` hold facts the page doesn't show yet; `store_page` and category pages are patch targets |
| `policies.json` | 13 policies | 7 policies | Cite as `policy:<id>`. There is deliberately no policy for order changes or cancellations |
| `rules.json` | ✓ | ✓ | Validator, simulator and decision code only. **Never show to Propose** |
| `calendar.json` | ✓ | ✓ | Launches, holidays, promos, weekly themes |
| `enquiries.json` | 1,468 threads (10,036 messages) | 160 threads (1,093 messages) | Multi-turn WhatsApp, Instagram and web-chat conversations in Manglish, BM, English and mixes |
| `signals.json` | ✓ | ✓ | One Signal per thread: customer text, message ids, and staff `replies` |
| `events.json` | 42 days | 14 days | Daily funnel per site and per product, plus pistachio sell-outs |
| `orders.json` | 2,098 orders | 234 orders | Line items, slice contents, swap top-ups, remarks, fulfilment, fees, exchanges |
| `personas.json`, `heldout.json` | 22 personas + 11 held-out | 15 personas + 8 held-out | Simulated shoppers and held-out tasks, written by an agent **blinded** to the planned fixes, then independently reviewed |

Shapes for every file are in [`SCHEMA.md`](SCHEMA.md).

## Ground truth (`_truth/<pack>/`, never give to the agent)

- `enquiry_labels.json` holds, for each thread: the topic, the category, and `asks[]`. Each ask has a label key, whether a live fix would have prevented it, and what the outcome would have been if fixed.
- `resolution_matchers.json` says which patch resolves which label key.
- `effects.json` holds assumed funnel multipliers once a fix is live.
- `scenarios.json` maps each scenario to its keys, weekly counts, expected agent behaviour, traps and fixtures.
- `plan_stats.json` and `topic_spec.json` are the generator's targets and the realised counts.
- [`_truth/STORYLINE_WINTER.md`](_truth/STORYLINE_WINTER.md) (main pack) and [`_truth/STORYLINE.md`](_truth/STORYLINE.md) (cake, clothing) are the week-by-week stories, scenario playbooks, suggested demo runs and numbers for the pitch. **They contain spoilers.**

`fixtures/patches/` holds 41 candidate patch sets (20 for winter) with their expected validator verdicts (pass, fail or needs_approval). Use them as unit tests for `validate()` and inputs for `applyPatches()`.

## How the agent teammate might use it

- **Load a whitelist.** Read these files from `packs/<pack>/`: `store`, `catalog`, `policies`, `rules`, `calendar`, `enquiries`, `signals`, `events`, `orders`, `personas`, `heldout` (and `reviews` for winter). Never glob the folder.
- **Pick the time window.** Filter signals by `at <= asOf` and diagnose the recent window. Suggested runs:
  - Winter: Run 1 (as of Sun 1 Nov) Thermal Duo colours and size guides; Run 2 (as of Sun 15 Nov) Layer Duo warmth with Ultra blocked, Legs Set fit, the warmth guide; Run 3 (as of Sun 29 Nov) flight-deadline notice, the cancellation policy gap, demand gaps, couple set approval.
  - Cake: Run 1 slice swaps and durian blocked; Run 2 pistachio allergens, approval split, bundle; Run 3 policy gap, demand gaps, delivery-FAQ hold.

  See `_truth/STORYLINE.md`.
- **Cluster in code first.** The plan assumed about 200 messages; there are about 1,500. Group the signals with code (keywords or embeddings, or LLM-labelled batches of about 50) and pass counts plus examples to Diagnose. Replay the signals inbox in compressed time.
- **Drop the automatic messages.** Ignore `kind: "prefill"` and `kind: "away_message"` when counting topics. Use `signals.replies` to spot inconsistent staff answers (the policy gap).
- **Categories are frozen.** The vocabulary is `info, option, bundle, findability, demand_gap, policy, policy_gap, none`, and `rules.routing` decides store change, merchant inbox or no action.
- **Show the after-effects.** To show what happened after a promotion, drop or alter later threads using `_truth/<pack>/enquiry_labels.json` and `resolution_matchers.json`, and rescale events with `effects.json`.
- **Sample shoppers on the affected pages.** Experiments should sample personas whose `landing` is on the changed pages (see SCHEMA.md). Use the same seeded sample for every arm.

## Realism notes

- **Winter pack.** Destination temperatures in POL-WARMTH-GUIDE are rough Dec–Jan climate averages from public sources (e.g. JMA/climate tables: Tokyo about 5–8°C, Sapporo about -1 to -6°C means; Seoul January about -6 to 2°C); Selangor's 2026 school holidays start 5 Dec, so late November is the pre-trip rush. Warmth and waterproof claims are guarded the way the cake pack guards halal claims (Trade Descriptions Act: no false descriptions of goods).
- **Market.** The setting is Malaysia:
  - Money and payments: RM prices; FPX, Touch 'n Go and DuitNow.
  - Delivery: zones around SS2.
  - Calendar: Deepavali on Sun 8 Nov 2026 (Mon 9 Nov off in lieu), 11.11, Black Friday on 27 Nov, payday at month end.
  - Customers: mixed Malay, Chinese and Indian names; chats in Manglish, BM, English and mixes.
- **Halal.** The shop is not halal-certified. The halal guardrail follows Malaysia's Trade Descriptions Act 2011 and its halal orders, under which promoting food as halal without JAKIM or state certification is an offence.
- **Funnel calibration.**

  | | Winter (main) | Cake | Clothing |
  |---|---|---|---|
  | Session conversion (website) | 2.3% | 3.0% | 2.3% |
  | Cart abandonment | 71% | 61% | 72% |
  | Checkout completion | 58% | 62% | 55% |

  We sanity-checked the funnel against the public [RetailRocket e-commerce dataset](https://www.kaggle.com/datasets/retailrocket/ecommerce-dataset) (2.76M events; Kaggle, CC BY-NC-SA 4.0; mirror doi:10.5281/zenodo.10998222). Its event-level view-to-cart rate is 2.6% and its visitor-level cart abandonment is 72%, matching Baymard's 70% average. We also checked published food & beverage and fashion benchmarks. Only aggregate ratios were compared: **no RetailRocket rows are included or derived**.
- **Seeding.** Customer names, chat timing, staff schedules (Aina on weekdays, Jess on weekends, Lina on Mondays and evenings) and reply delays are all seeded. Orders respect the store's own rules: the 2-day notice for whole cakes, the 2pm same-day cut-off, no Monday service, and the 15-a-day pistachio limit.

## Rebuilding

Winter pack:

```bash
python3 -I tools/build_winter.py              # plan, orders, events, reviews plan, truth (deterministic)
python3 -I tools/check_winter.py              # order/event invariants (should print 0 failures)
python3 -I tools/make_batches.py --pack winter 40
# chat text is written by LLM agents from _build/winter/batches using tools/WRITER_GUIDE_WINTER.md; review text from _build/winter/review_batches
python3 -I tools/validate.py --all --pack winter
python3 -I tools/assemble.py winter           # -> packs/winter/enquiries.json, signals.json, _truth/winter/enquiry_labels.json
python3 -I tools/build_winter.py --sync       # moves chat-linked orders to match the chat text, rebuilds events, assembles reviews.json
python3 -I tools/check_winter.py && python3 -I tools/validate.py --assembled --pack winter
```

Cake and clothing packs:

```bash
# run from this folder (the tools find their files relative to themselves)
python3 -I tools/build_plan.py    # plan, orders, events, truth stats (deterministic)
python3 -I tools/check_plan.py    # invariant checks (should print 0 failures)
python3 -I tools/make_batches.py  # writer batches for the chat text
# chat text is written by LLM agents from _build/<pack>/batches using tools/WRITER_GUIDE.md
python3 -I tools/validate.py --all
python3 -I tools/assemble.py      # -> packs/<pack>/enquiries.json, signals.json, _truth/<pack>/enquiry_labels.json
python3 -I tools/validate.py --assembled
```

Re-running `build_plan.py` reproduces the plan, orders and events exactly. It also applies `_build/<pack>/order_overrides.json` automatically: these are order fixes from the chat-to-order consistency audit, so that each order matches what was agreed in its chat. The chat text in `_build/*/written/` comes from LLM writers, so keep those files if you rebuild.

## How the winter chat text was made and checked

1. A seeded planner (`tools/build_winter.py`) fixed every thread's topic, date, channel, customer, language style, staff member, the facts staff must use (`staff_facts`: prices, price differences, stock, shipping dates), the outcome and any linked order. Writers never chose those.
2. 30 writer agents wrote the threads from `tools/WRITER_GUIDE_WINTER.md` (about 40 each); a separate adversarial reviewer per batch checked every thread against its plan, order and the store files and rewrote what was wrong (typically 20–40 threads per batch: repeated openers, customers claiming an order too early, warmth claims). A cross-batch pass removed duplicates.
3. `build_winter.py --sync` moves each chat-linked order so it is placed when the chat says it was (507 orders) and aligns top-up payments with the payment-link messages; order notes on chat-linked bundle changes match what was packed.
4. Automatic checks: `check_winter.py` (prices, fees, promos, stock, cut-offs, dispatch days, timelines, statuses, reviews after delivery, funnel order) and `validate.py` (warmth guarantees, "waterproof", airline claims, RM amounts, sizes, placeholders, duplicates) both report 0 errors.
5. Blind test: four judges who never saw the labels classified 120 stratified threads. They recovered the labelled **topic for 100%** and the **outcome for 93%**; mean realism **7.3/10**. They found store facts "very accurate"; the 10 genuine fact slips they flagged (a dispatch day, a delivery range, a fleece-vs-down suggestion) were fixed. Two auditors checked 120 more order-linked threads against their orders and fixed 35 chat-side issues; the order-side issues they found (sold-out leggings packed, failed-payment timestamps, top-up timing) were fixed in the generator.
6. Known residue: some staff quick replies repeat across threads (as real quick replies do), and a few customers write more formally than marketplace chat usually is.

## How the cake and clothing chat text was made and checked

1. A seeded planner fixed every thread's topic, date, channel, customer, language style, outcome and linked order. Chat writers never chose those.
2. 37 writer agents wrote the threads from `tools/WRITER_GUIDE.md`, one batch of about 45 each. A separate adversarial reviewer per batch then checked every thread against its brief, its order and the store facts, and rewrote 965 threads.
3. A cross-batch pass removed duplicate openers and over-used quick replies.
4. A consistency audit compared all 875 threads that have an order (plus flagged ones) with their order and the store rules. It made 76 text edits and 63 order overrides.
5. Automatic checks: `check_plan.py` (store-rule invariants on orders and events) and `validate.py` (halal and nut claims, RM amounts, placeholders, duplicates, timestamps) both report 0 errors.
6. A blind test: four judges who never saw the labels classified 123 stratified threads.
   - They recovered the labelled **topic for 99%** (122 of 123) and the **outcome for 82%**. The misses are mostly "undecided" vs "not a sales chat".
   - Mean realism was **7.5/10**.
   - Their remaining findings were fixed: a timestamp-ordering bug in assembly, staff naming the customer's area before being told (73 threads), and two over-claiming staff lines.
