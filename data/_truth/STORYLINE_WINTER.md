# Storyline, pitch and scenario playbook: Kabus Travel Wear (main pack)

> **Spoilers.** This file describes the problems planted in the data and the fixes we expect the agent to find. Keep it out of every agent prompt and away from the persona writer. It's for the team and the pitch.

## Seed version (what the app loads, 4 Dec)

The app starts from the simplified seed (`packs/winter/seed/`):
- **Rules of the seed:** unlimited inventory, no orders table (purchases are `buy` events), no refunds.
- **What it changes for the story:**
  - **Evidence:** it comes from **chats and events**. The order-side numbers below (wrong colours packed, heel-pull exchanges, unpaid top-ups, cancellations) exist only in the rich pack, so quote them as "in the full simulated history" or leave them out.
  - **Ultra Warm:** it isn't on sale until about 15 Jan 2027, rather than sold out. The blocked moment still holds: `rules.json` blocks offering it.
  - **Removed chats:** refund, cancellation and exchange chats are gone. S9 (the cancel/change policy gap) is therefore not in the seed.
  - **New chats:** 55 conversations for `product_name_misleading`:
    - "Head-to-Toe set got jacket?" (B04, 7)
    - "Layer Duo Light = light colour?" (B03, 6)
    - "Legs Warm Set = leg warmers?" (B02, 6)
    - "Long Johns top or bottom?" (W05, 4)
    - "Hand warmers 10 pairs = 20 pieces?" (W12, 4)
    - the S11 findability chats (W03, W05, W12)
    The agent's fix is "patch product name".
- **Seed topic counts:** `bundle_swap` 356 (S1–S3), `product_description_misleading` 322 (S4, S5, S7), `policy_misleading` 114 (S6, S12), `product_name_misleading` 55, `item_not_found` 52 (S10), `bundle_offer` 26 (S8), `none` 155.

## The pitch opening (story first, then the product)

YC's demo-day advice is to say clearly what you do, tell it as a story, and keep it short; demo-day slots are about two and a half minutes ([YC: guide to demo day pitches](https://www.ycombinator.com/blog/guide-to-demo-day-pitches/), [Paul Graham: How to present to investors](https://paulgraham.com/investors.html), [YC: How to design a better pitch deck](https://www.ycombinator.com/blog/how-to-design-a-better-pitch-deck)). A shape that fits this data:

1. **Hook: one person, one week.**
   > "Imagine you're Joanne. You sell thermals and winter jackets from a shoplot in Puchong to Malaysians flying to Japan and Korea. It's late November and school holidays start on Friday. This week alone, 261 customers messaged you on WhatsApp, the marketplace app, Instagram and your website: in Manglish, BM and English, mostly after you've closed. You took 1,400 orders, shipped 1,100, cancelled 93 and handled 56 exchange requests. Your two staff answer the same five questions all day, and every answer is a little different."
2. **The problem, in her numbers** (all from the simulated store, six weeks):
   - 1,171 chats, 60% arriving after hours, median first reply about an hour;
   - 5,132 orders across three sales channels, 239 cancellations, 194 exchanges, 341 reviews;
   - 3 in 10 chats are people trying to **customise a bundle** the website won't let them change: mixing colours in the Thermal Duo, footless leggings in the Legs Set, a warmer top in the Layer Duo;
   - staff work around it with order notes and payment links, and it leaks: 17 Duos packed in the wrong colour because a note was missed, 23 leggings exchanged because the footed ones pull at the heel, 26 unpaid top-up links.
3. **The insight:** the answers are already in her chats, orders and reviews. Nobody has time to read them together.
4. **The product (demo):** an agent that reads all of it, finds the patterns, and turns them into checked changes to her store: it **proposes, tests, and only ships what helps and stays within her rules**. Show Run 1 → Run 2 → Run 3 below.
5. **The blocked moment:** the agent sees 26 customers asking for Ultra Warm and proposes it; her rules say it's sold out until 15 Jan, so the change is blocked, repaired, and the demand goes to her inbox instead. The same guardrails stop "guaranteed warm" or "waterproof" claims from reaching her pages.
6. **The close:** "Every small seller has this inbox. The fixes are in it."

Use the simulated numbers as "in our simulated store", never as a real seller's numbers.

## The world

**Kabus Travel Wear** (Puchong, Selangor) sells thermals, fleece-lined leggings, wool-blend socks, accessories and packable jackets. Owner **Joanne** (evenings, decisions), **Aiman** (weekdays, also packs) and **Kavitha** (Saturdays; Sundays from 15 Nov).

- Sales channels: own website (about 58% of orders), a marketplace store (35%), WhatsApp payment-link orders (7%). AOV about RM125; about RM628k over six weeks.
- Chats: WhatsApp 45%, marketplace chat 24%, website chat 18%, Instagram 13%. Languages: Manglish 36%, English 31%, BM 14%, BM–English mix 13%, Chinese–English mix 7%.
- Window: **Mon 19 Oct – Sun 29 Nov 2026**. School holidays start 4–5 Dec, so late November is the pre-trip rush. Nothing on the website changes during the window (a **no-agent baseline**).

| Week | Dates | What happens | Chats | Orders (paid) |
|---|---|---|---|---|
| W1 | 19–25 Oct | Steady autumn trade; Thermal Duo bestseller; payday 25 Oct. Colour-mix requests lead. | 126 | 433 |
| W2 | 26 Oct–1 Nov | First feedback from early-October travellers (footed leggings at the heel, Light too thin). | 145 | 531 |
| W3 | 2–8 Nov | **Creator reel on the Layer Duo (4 Nov)**: buyers heading to Seoul/Hokkaido want warmer tops. **Beige sells out in M/L (6 Nov).** Deepavali 8 Nov. | 187 | 731 |
| W4 | 9–15 Nov | No dispatch 8–9 Nov, then **11.11 (KABUS11)**: biggest days; courier backlog 14–20 Nov; payment glitches. | 228 | 1,026 |
| W5 | 16–22 Nov | Families planning school-holiday trips: kids' sizes, flight deadlines, cancellations. | 224 | 857 |
| W6 | 23–29 Nov | Payday + **Black Friday (15% off bundles)**: peak week; "won't arrive before my flight" cancellations jump to 33. | 261 | 1,412 |

## Suggested demo runs (the `asOf` cut-offs)

Observe filters chats (and orders/reviews) with `at <= asOf`; Diagnose looks at the most recent two weeks.

| Run | Window | What the agent should find | Expected outcome |
|---|---|---|---|
| **Run 1**, as of Sun 1 Nov | 19 Oct – 1 Nov: 271 chats, 964 orders | 30% of chats are bundle changes; **Thermal Duo colours** lead (49 asks), backed by 246 Duo orders with colour notes and wrong-colour exchanges. Size questions (60 asks). Hidden Long Top. | **S1**: optional colour picker promoted; required picker rejected (simple buyers). **S5** size guides. **S11** findability. |
| **Run 2**, as of Sun 15 Nov | 2–15 Nov: 415 chats, 1,757 orders | Layer Duo **warmth** requests surge after the reel (38 asks + 12 for Ultra); **Legs Set fit** (43); warmth questions (56); jacket waterproof questions; 11.11 noise. | **S3**: warmth options at exact price differences; **Ultra blocked → repaired**; free upgrade → approval. **S2** legs fit. **S4** warmth guide (claims guardrail). **S7** jacket facts. |
| **Run 3**, as of Sun 29 Nov | 16–29 Nov: 485 chats, 2,269 orders | **Flight-deadline** chats (63) and cancellations (50 "won't arrive in time"); **cancel/change policy gap** (22 chats, four different staff answers); **kids' thermals** demand; couple/family sets. | **S6** cut-off notice; **S9** policy gap → merchant inbox; **S10** demand gaps → inbox; **S8** bundle → approval; **S12** hand-warmer FAQ → hold. |

## Scenarios (machine-readable copy: `_truth/winter/scenarios.json`)

### S1: Thermal Duo colours (the hero) · `option:duo_colour`
- **Signals:** chats ("1 grey 1 beige can?", "his and hers so we don't mix up"); orders: 246 of 937 Duo lines carry colour notes; 17 wrong-colour exchanges (notes missed); reviews ("wish I could pick colours").
- **Fix:** `add_option_group` slots on B01, colours at RM0 (`winter_s1_duo_colour_B_optional`). Variant A (required, no default) is valid but hurts low-patience simple buyers → reject.
- **After-effects:** of 49 colour asks in Run 1, 36 are labelled preventable; packing errors from missed notes stop (`effects.json`).

### S2: Legs Warm Set fit · `option:legs_fit`
- **Signals:** footless/stirrup and crew/knee-sock requests; 23 footed heel-pull exchanges from tall buyers; B02 orders with style notes and RM4 sock top-ups.
- **Fix:** style (single, free) + socks (slots, crew +RM2, knee +RM5) (`winter_s2_legs_fit_good`); wrong knee surcharge → needs_approval.

### S3: Layer Duo warmth, Ultra blocked · `option:layer_warmth`, `blocked:ultra_warm`
- **Signals:** after the 4 Nov reel, Seoul/Hokkaido/Cappadocia buyers ask to upgrade; staff send top-up links; 26 ask for Ultra (sold out until 15 Jan).
- **Fix:** per-slot surcharges Light→Warm +10, Light→Extra +26, Warm→Extra +16 (`winter_s3_layer_warmth_good`).
- **Blocked moment:** a candidate with Ultra fails `rules.unavailable` → Repair removes it → pass (`winter_s3_layer_with_ultra`). A "free upgrade" is a disguised price cut → approval (`winter_s3_layer_free_upgrade`).

### S4: Warmth guide with a claims guardrail · `info:warmth_guide`
- Destination questions and "Light was too thin" reviews. Info block citing POL-WARMTH-GUIDE + POL-WARMTH-RATING, saying it's a guide (`winter_s4_warmth_guide_good`). "Guaranteed warm at -15°C" fails (`..._bad_guarantee`).

### S5: Size guides per product · `info:size_guide`
- Height/weight questions on every bundle; 112 wrong-size exchanges. Per-product guides (snug tops; leggings height rule) pass; one generic "size up" FAQ is wrong for base layers → hold/reject.

### S6: Delivery before the flight · `faq:delivery_timing`
- Chats rise from 13 (W1) to 37 (W6); "won't arrive in time" cancellations from 4/week to 33 in W6. Notice citing POL-SHIPPING/EXPRESS/PICKUP passes; "guaranteed before your flight" fails.

### S7: Jacket facts · `info:jacket_specs`
- "Waterproof? Can play snow?" Facts block from W14 attributes passes; "waterproof, perfect for snow play" fails.

### S8: Couple/family set · `bundle:family_pack` → approval (too cheap → fail).

### S9: Policy gap · `policy_gap:cancel_change`
- 46 chats; staff answer A (refund, 20), B (store credit, 8), C (can't cancel, 11), D (ask Joanne, 7). Orders show 168 refunds vs 71 store credits. → MerchantItem `policy_gap` with quotes from `signals.replies`; no store change until Joanne writes a policy.

### S10: Demand gaps · `demand_gap:*`
- Kids' thermals (16, rising in W4–W6 with family trips), jacket rental (9), snow boots (9), hijab inners (6), snow pants (6), ski wear (4), 3XL (2). → inbox with counts.

### S11: Findability · Long Thermal Top (under "More") and Men's Long Johns (under bottoms).

### S12: Hand warmers on flights · answer from POL-HAND-WARMERS; few chats, no sales change → hold.

### S13: Noise · order status (courier backlog), promo codes, payment failures, restock asks, group orders, thank-yous → no action.

## Cross-source signals (what makes this more than a chat classifier)

| Pattern | Chats | Orders | Reviews |
|---|---|---|---|
| Duo colour mixing | colour requests | colour notes on Duo lines; wrong-colour exchanges (shop error) | "wish I could pick colours"; 1–2★ for wrong colour |
| Legs fit | footless/stirrup/sock requests | style notes, sock top-ups, heel-pull exchanges | "foot part pulls at the heel" |
| Layer warmth | upgrade requests, Ultra asks | grade top-ups; unpaid top-ups → standard set packed or cancelled | "Light too thin in Seoul" |
| Flight deadline | "will it arrive?" | `wont_arrive_in_time` cancellations rising in W5–W6 | "express saved me" |
| Policy gap | four different staff answers | refunds vs store credits for the same reason | – |

## Simulating the after-effects (for any timeline)

The window is a no-agent baseline. To show "after the fix went live on day X": for each later thread, look up `_truth/winter/enquiry_labels.json`; if every ask's key is resolved by a live patch (`resolution_matchers.json`) and `preventable_if_fixed` is true, drop the thread (the customer found the answer on the page); otherwise keep it, using `if_fixed` as the new outcome. Rescale `events.json` with `effects.json` (assumptions, not measurements). The labels are seeded assumptions: they show whether a fix targets the right questions, not how big the effect would be in real life.
