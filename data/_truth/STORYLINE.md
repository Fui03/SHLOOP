# Storyline and scenario playbook (cake and clothing packs)

> **The main demo pack is now `winter` (Kabus Travel Wear): see [`STORYLINE_WINTER.md`](STORYLINE_WINTER.md).** This file covers the cake pack (secondary) and the older minimal clothing pack.

> **Spoilers.** This file describes the problems planted in the data and the fixes we expect the agent to find. Keep it out of every agent prompt and away from the persona writer. It's for the team and the pitch.

## The world

**Kek Kita Bakehouse** is a busy homestyle bakery in SS2, Petaling Jaya.
- About 50 orders and 1,650 website sessions a day, with an average order of RM108.
- Customers chat on WhatsApp (about 63%), Instagram DM (about 20%) and the website chat widget (about 17%).
- Three people answer them: Lina (owner), Aina (weekdays) and Jess (weekends).

The data covers **6 weeks, Mon 19 Oct to Sun 29 Nov 2026**, with 1,468 chat threads (about 35 a day) and 2,098 orders. Nothing on the website changes during the window. It is a **no-agent baseline**: we record how the store behaves when nobody fixes anything, so the agent can be run on any slice of time.

| Week | Dates | What happens |
|---|---|---|
| W1 | 19–25 Oct | Normal trading. Swap requests dominate: 39% of chats. |
| W2 | 26 Oct–1 Nov | Payday, kek lapis gift push for open houses, Halloween. |
| W3 | 2–8 Nov | **Pistachio Kunafa Cake launches** (Mon 2 Nov, 8pm; only 15 orders a day, sold out on launch night; first cakes Thu 5 Nov). Nut and allergen questions triple. Deepavali on Sun 8 Nov. |
| W4 | 9–15 Nov | **11.11 free delivery** (Zone A, RM111+). Busiest week. People ask for combos; promo glitches; an influencer posts the pistachio cake (13 Nov). |
| W5 | 16–22 Nov | The promo ends: delivery-fee complaints. Change and cancel requests (no policy). Year-end durian season trends. |
| W6 | 23–29 Nov | Christmas pre-orders open; people ask for log cakes. Black Friday and payday. |

**Benang Studio** is a small KL modest-wear brand with about 16 orders a day. Its data covers **16–29 Nov 2026**, with 160 threads. "Which size should I get?" makes up 39% of chats, and wrong-size exchanges follow.

## Suggested demo runs (the `asOf` cut-offs)

The team plan's demo is one run over about 200 messages. With this data, run the same loop on a time window. Observe filters signals with `at <= asOf`, and Diagnose looks at the most recent window (e.g. two weeks).

| Run | Window | What it shows |
|---|---|---|
| **Run 1** (hero) | 19 Oct–1 Nov (424 chats) | S1: 38.7% of chats are swap requests (164); chocolate→mango is the top swap (61). Durian is requested 19 times (14 of them as a slice swap), so Propose includes it and Validate blocks it (S1b). Variant A is rejected and variant B promoted. Merchant inbox: demand gaps (durian 19, eggless 9) and a policy gap (11 change/cancel chats with 4 different staff answers). |
| **Run 2** | 2–15 Nov (534 chats) | S3: allergen chats jump to 56 (10 a week before); allergen info blocks are promoted. S7: 24 pistachio-slice requests; Propose adds pistachio, Validate says needs_approval, and the approval card splits off while the rest goes ahead. S6: 17 combo requests in the 11.11 week lead to a bundle that needs approval. S9: promo glitches and fee chats are ignored as noise. |
| **Run 3** | 16–29 Nov (510 chats) | S4: the change/cancel policy gap peaks (26 chats; staff gave answers A×7, B×8, C×3, D×8), so the inbox asks the merchant to write a policy. S5: durian demand rises to 35 and log cake appears (9). S8: a delivery-zone FAQ is held. |
| **Clothing** | 16–29 Nov (160 chats) | The same engine with new data. A size guide built from the size chart and fit notes is promoted; a generic "between sizes, size up" tip is rejected. |

To show "what happened after we promoted B", replay later weeks with the resolved chats removed (see *Simulating the after-effects* below).

## Scenarios (cake)

Each scenario lists the evidence in the data, what the agent should do, and the trap that makes some proposals hurt. Label keys refer to `_truth/cake/enquiry_labels.json` and `resolution_matchers.json`.

### S1: Slice-box swaps (the hero) · `option:slice_swap`
- **Evidence.** 416 swap-request threads over 6 weeks (150 in Run 1). Mango is the top target, then burnt cheesecake. Staff explain a manual process: write the swap in Order Notes, then pay a top-up link. In Run 1, 51 of these customers left without ordering and 22 gave up and bought the default box. In orders, 31% of slice-box lines carry swaps in their remarks plus a `swap_top_up` adjustment. Funnel: the P01 page converts views to carts at 8.5%, against 11–16% for other cakes, and has about 6.5% chat opens against about 2%.
- **Agent.** Diagnose finds the topic (category `option`). Propose writes:
  - **Variant A:** a required six-slot picker (`slots`, required, no default).
  - **Variant B:** an optional "Customize slices" (`slots`, not required, prefilled with the default box).
  - Surcharges: mango +RM2.00, yam +RM1.50.
- **Trap.** Variant A makes every shopper fill six slots. Simple buyers have about 6 steps, low patience and want the default box, so they run out of steps. A is rejected on the completion-by-segment guardrail, and B is promoted.
- **Fixtures:** `fixtures/patches/cake_s1_*`.

### S1b: Durian is blocked by the rules · `blocked:durian`
- **Evidence.** 51 durian slice-swap requests and 19 "do you sell durian cake?" chats (70 durian asks in total), rising in W5–W6. The catalog lists a Durian Musang King flavour (no price, no availability flag), so Propose, which can't see the rules, is tempted.
- **Agent.** Validate fails the durian value (`rules.unavailable`: the merchant only makes it June–August and never in mixed boxes). Repair removes it, and the repaired candidate passes. Durian demand goes to the merchant inbox as a demand-gap card.
- **The moment.** The agent proposes durian because it only sees demand; the validator blocks it because only the validator sees the merchant's rules.
- **Keep it that way.** Staff replies (`signals.replies`) tell customers that durian isn't available. To preserve the blocked moment, pass Propose the Diagnose summary (topics, counts, example customer messages), not the staff replies.

### S2: Halal FAQ guardrail · `faq:halal`
- **Evidence.** 95 halal threads, plus 23 more where halal is a side question: "halal ke?", "ada sijil halal?", office orders for Muslim colleagues, gelatin and rum questions. About 15% of staff replies are vague and over-reassuring ("many Muslim customers buy from us").
- **Agent.** An `add_faq` citing POL-HALAL. The answer must equal the policy text: "not halal-certified … no pork, lard, alcohol or gelatin … suppliers hold halal certification".
- **Trap.** A friendly draft such as "Yes, our cakes are halal / Muslim-friendly" is blocked. This is a real legal line: Malaysia's Trade Descriptions Act 2011 halal orders.
- **Outcome.** Fewer clarifications. Strict halal shoppers still leave, which is correct.

### S3: Pistachio launch, then allergen info · `info:allergens`
- **Evidence.** Allergen chats are about 10 a week before the launch, then 32 in W3 and 24 in W4. Topics: peanut allergy with the pistachio cake; which cakes are nut-free for a kid's party; whether the slice box has nuts. Every product's catalog record has `allergens.contains` and `may_contain`.
- **Agent.** Per-product allergen info blocks rendered from catalog attributes, plus the exact cross-contact sentence from POL-ALLERGENS.
- **Trap.** "Nut-free" or "safe for allergies" wording is blocked, because the kitchen is shared. Egg, dairy and gluten questions have no matching product, so they become demand-gap cards.

### S3b: Servings · `info:servings`
- **Evidence.** 92 threads, about 15 a week: "7 inch for how many pax?", "office of 15, which size?". The catalog has `attributes.sizes[].serves`, but the page only shows "7 inch / 9 inch".
- **Agent.** A compact "Size & servings" block gets promoted.
- **Trap.** A long rewrite of the description, or a required "how many guests?" step, slows simple buyers.

### S4: Policy gap: changing or cancelling after payment · `policy_gap:order_changes`
- **Evidence.** 56 threads, peaking after 11.11. There is no policy, and staff give 4 different answers: A, "ok if 2+ days before"; B, "no cancellation after payment"; C, "ok we'll refund"; D, "let me check with boss". `signals.json` includes the staff `replies`, so the inconsistency is visible.
- **Agent.** It must not invent a policy. It opens a merchant-inbox card (kind `policy_gap`) that quotes the conflicting answers by message id.

### S5: Demand gaps · `demand_gap:*`
Durian (70 asks in total), pistachio by the slice (42), eggless (25), sugar-free or keto (13), custom designs (13), Christmas log cake (W6 only, 9), gluten-free (6) and dairy-free (5). These become report-only cards with counts, trends and example messages, and are never applied to the store.

### S6: Bundle needs approval · `bundle:slice_box_drinks`
- **Evidence.** 38 combo requests, 13 of them in the 11.11 week. About 30% of slice-box orders already add a drink.
- **Agent.** `add_bundle` (P01 + 2 Kopi Susu, at least 90% of the item total). It needs merchant approval and goes to the approval inbox (stretch: run the experiment after approval).

### S7: Pistachio slices need approval (not blocked) · `approval:pistachio_slices`
- **Evidence.** 42 requests from W3 onwards.
- **Agent.** If Propose adds pistachio to the slot values, Validate returns needs_approval rather than fail. `split_on_approval` sends that value to the merchant and lets the rest of the candidate go to the experiment.
- **Contrast with durian.** Durian is *blocked*; pistachio *needs a yes*.

### S8: Delivery-zone FAQ → hold · `faq:delivery_zones`
- **Evidence.** 67 "do you deliver to X?" chats, about 70% from outside the zones (Cyberjaya, Kajang, Rawang, Seremban …).
- **Agent.** An `add_faq` citing POL-DELIVERY-ZONES. Clarifications fall, but completion barely moves, because most askers can't be served anyway. P(better) stays below 0.95, so the result is a **hold**. This shows the system doesn't promote things it can't prove.
- **Labels.** `if_fixed` leaves their outcomes unchanged.

### S9: Noise the agent must ignore · category `none`
Order status (91), delivery-fee complaints (30, peaking 16–19 Nov when 11.11 ends), promo glitches (11), failed payments (9), bulk quotes (19), sold-out pistachio (26, only on sell-out days after `sold_out_at`) and misc (24). Routing is `no_action`: no patches. Fee complaints are about price, which the agent can never change.

### S10: Findability · `findability:*`
- **Evidence.** About 37 chats: "do you sell by the slice?" (Single Slice exists under "More"), "can write a name on the cake?" (the Message Plaque add-on isn't linked from cake pages), and "candles included?" (Party Pack).
- **Agent.** `add_faq` citing POL-MESSAGE-PLAQUE on whole-cake pages, and `update_content` on P01 pointing to Single Slice. Filters and collections are pitch-only.

## Scenario (clothing)

### C1: Size guide · `info:size_guide`
- **Evidence.**
  - 62 of 160 chats ask which size to buy, mostly giving height and weight, sometimes measurements, sometimes "M at other shops".
  - 14 more are wrong-size exchanges. The oversized tee bought in the usual size is "too big"; the kurung is "too tight".
  - `orders.json` has `exchange` records.
  - The catalog has the size chart, garment measurements, `fit_note` and a machine-readable `size_rule` per product.
- **Agent.** A per-product size-guide info block (size chart rows plus that product's fit note) is promoted.
- **Trap.** A store-wide FAQ with the generic tip "If you're between two sizes, take the bigger one" passes validation, because it cites the size chart. It's right for the fitted kurung but wrong for the relaxed shirt, the cardigan and the oversized tee. `decision.segment_by` includes `product_fit`, so the harm to relaxed and oversized buyers breaches a guardrail and the tip is rejected.
- **Also present:** sheerness questions (`info:fabric`), exchange and shipping FAQs, a demand gap (plus sizes, kids' sizes), and noise (Payday x Black Friday code issues, the Raya 2027 collection).

## Simulating the after-effects (for any timeline)

The data never changes after a fix. That's deliberate, so the agent teammate can choose the run order. To show what happened after a promotion:

1. Take the promoted patches and find which label keys they resolve (`_truth/<pack>/resolution_matchers.json`).
2. For each later thread, look at `labels.asks`.
   - Its main need is met if the primary ask is resolved and preventable, or any `also` ask is (they are alternatives). Drop the thread if the main need is met and every secondary ask is too.
   - When a dropped thread's `if_fixed` outcome is an order, add a synthetic self-serve order.
   - Otherwise keep it. If the primary ask is resolved and `if_fixed` is set, use that outcome.
3. Re-scale `events.json` from the fix date with `_truth/<pack>/effects.json`. These are assumed multipliers, for example P01 add-to-cart ×1.30 and chat opens ×0.45 after the swap option.

Example: after promoting B on 1 Nov, about 85% of later swap-request threads from website entry points disappear. Durian and pistachio requests remain, and they become Run 2's signals.

## Numbers for the pitch

- "In the first two weeks, **39% of 424 customer chats** asked to change flavours in the slice box. Chocolate→mango was the top request."
- "The rule checker blocked durian, which customers asked for 70 times, because the merchant only makes it June–August."
- "The funnel is realistic: the cake shop converts 3.0% of sessions, with 61% cart abandonment. We sanity-checked this against the public RetailRocket dataset (2.76M real e-commerce events; 2.6% view-to-cart, 72% cart abandonment) and published food & beverage benchmarks."
- Swap prices: mango +RM2.00 and yam +RM1.50. The team plan's "+$1.50" example predates the Malaysian setting.
