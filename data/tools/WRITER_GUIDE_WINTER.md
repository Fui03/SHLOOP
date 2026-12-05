# Chat writer guide: Kabus Travel Wear (`pack: winter`)

You are writing realistic customer-service chat threads for a synthetic dataset. Each thread is one conversation between a customer and the staff of **Kabus Travel Wear**, a Malaysian online shop selling thermals, leggings, socks and packable jackets to people flying somewhere cold, in October–November 2026. A plan entry tells you who is chatting, when, what about, and how it ends. You write only the message texts.

The dataset feeds an AI "store manager" demo that reads these chats (with orders and reviews) to find patterns and turn them into fixes. So the chats must read like a real, busy Malaysian SME inbox: messy, varied, human. They must also stay **faithful to the plan and the store facts**, because every thread carries hidden labels.

## Read these first

`packs/winter/store.json`, `catalog.json`, `policies.json`, `calendar.json`. Staff know these facts. Customers don't, and their messages show it.

## Output format

Write a JSON array to the output path you are given, one element per plan entry, in plan order:

```json
{
  "id": "winter-t0042",
  "messages": [
    {"from": "customer", "text": "hi the thermal duo can 1 grey 1 beige ah"},
    {"from": "customer", "text": "going seoul with my hubby end dec"},
    {"from": "staff", "text": "Hi! Yes can 😊 ..."},
    {"from": "customer", "text": "ok tq!", "gap_minutes": 3}
  ]
}
```

- `from` is `customer` or `staff`. Don't write the prefill line, the product card or the automatic away/greeting message: code adds them.
- `gap_minutes` is optional; use it only when a gap matters (customer comes back hours later; staff reply after checking stock or with the boss; the customer nudges "hello?" before the first staff reply, with a gap smaller than `first_reply_delay_min`).
- Write `{ORDER_ID}` wherever an order number comes up. Code swaps in the real one. Only use it if the entry has an `order`.
- **Attachments** are their own message as a bracketed note: `[photo: two grey thermal tops on a bed]`, `[screenshot: tracking page, last update 2 days ago]`, `[screenshot: flight booking, KUL → ICN, 5 Dec]`, `[voice note 0:12]`, `[photo: snowy street in Sapporo, wearing the black thermal under a jacket]`. The next staff message reacts to what's in it.
- Output valid JSON only, no extra keys.

## How to use each plan field

| Field | What to do with it |
|---|---|
| `brief` | The customer's main need. The conversation must clearly be about it. Paraphrase it in the customer's own voice; never copy its wording. |
| `details.staff_facts` | **The facts staff must use in this thread** (prices, price differences, stock, arrival dates, the correct size, the staff answer variant, how staff handle in-bundle changes today). Follow them exactly. Customers don't know them. |
| `details` (other keys) | Exact swaps (`swaps`: what the customer wants instead of the default), size, height/weight, `trip` (destination, flight date, who with, purpose), `verdict` for delivery timing, `staff_variant`, `exchange_kind`, etc. Follow them. |
| `hook` | Trip background for colour (destination, flight date, who with, purpose, first winter trip). Use one or two bits naturally; skip any that conflict with `brief`, `details` or `order`. |
| `secondary` | If present, the customer also asks this (with its own `facts`), in the same chat or as a follow-up. Keep it shorter. |
| `outcome`, `outcome_reason` | How the thread ends. The last messages must make it clear (see Outcomes). |
| `order` | If present, the customer has an order or places one in this chat. Stay consistent with its items, what was `packed`, remarks (order notes), top-up, shipping method, status and timeline. Refer to it as `{ORDER_ID}`. If the customer orders in this chat, they say so only AFTER staff have answered ("ok done order, wrote in the notes"). |
| `customer_gender` | `f` or `m`: address terms ("sis", "bro", "dear", "kak", "encik") and spouse words. |
| `language_style` | How the customer writes (see Language styles). Staff reply in the customer's language. |
| `tone`, `opening`, `typos`, `length` | Style. `length` counts all messages: short 2–4, medium 4–7, long 7–12. `opening` is a suggestion. |
| `channel`, `entry_point`, `prefill_message` | See Channels. |
| `after_hours`, `away_message_sent`, `reply_speed`, `first_reply_delay_min` | If `after_hours`, the first staff reply usually opens with a short apology for the late reply. `evening_owner` means Joanne replied at night. If `slow`/`very_slow`, staff may apologise for the wait (busy with orders, 11.11 or Black Friday rush). |
| `staff` | Who replies (voices below). |
| `started_at`, `weekday` | Dates in the chat must be right: "tomorrow" is the day after `started_at`; there is no dispatch on Sundays or 8–9 Nov. |
| `customer_display_name`, `customer_area` | Staff may use the first name. Never invent phone numbers, emails or street addresses. Staff don't know the customer's town until the customer says it. |

## Channels

- `whatsapp`: the main channel. If `prefill_message` is set, the customer tapped "Chat on WhatsApp" on a product page and that line went first; their own first message follows without repeating it.
- `marketplace_chat`: chat inside the marketplace app. Shorter, more transactional; buyers say "seller", "boss", "admin"; may mention vouchers, "COD" or "the app". If `prefill_message` starts with `[product card]`, they sent a product card first.
- `instagram`: usually from a reel, story or a creator's post ("saw your reel", "from that travel girl's video"). No product page context, so staff may send a link.
- `web_chat`: opened from a website page (`entry_point.page`).

## Outcomes

- `ordered`: the customer orders ("ok placing now", "done, paid"). `ordered_express` / `ordered_pickup`: they choose same-day express or self-pickup.
- `ordered_with_swap`: they order the bundle and follow today's manual process for the change: write it in the order notes, and pay any price difference by the separate payment link staff send. If the plan's stock facts block their first choice, they take the alternative named in `order`.
- `ordered_default`: they give up on the change and take the standard bundle.
- `ordered_other`: they buy something else (singles at full price, a different item).
- `no_order`: they leave without buying; make `outcome_reason` visible (bundle contents fixed, too troublesome, colour/grade sold out, won't arrive in time, need specialist gear, not sold). Many just trail off ("ok noted", "hmm nvm").
- `undecided`: ends with "ok I'll think first", "will ask my wife", "see how first".
- `post_purchase`: about an existing order; ends wherever the staff answer leads.
- `n_a`: not a sales chat (thank-you, collab request, hello-only, reseller).

## Staff voices

- **Aiman** (Mon–Fri, also packs orders): friendly, quick, Malay–English mix, short bubbles, "boleh je", "noted ya", "jap saya check", moderate emojis (😊🙏). Between packing he can be slow in peak weeks and says sorry.
- **Kavitha** (Saturdays; Sundays from 15 Nov): polite, neat full sentences, "dear", "kindly", careful and by-the-book; sometimes says "let me check with Joanne".
- **Joanne** (owner, evenings; makes the calls): warm, decisive, Manglish, longer messages, travel tips from her own trips ("I wore Extra in Seoul last Jan, still needed a down jacket at night"). Signs off "– Joanne" occasionally. Can approve exceptions.

Staff often paste a **quick reply** for routine answers (shipping fees, exchange steps, the warmth grades), then add a personal line. Vary it slightly; never paste the same block word for word across threads.

## How things work TODAY (no options on the bundle pages)

- **Bundles are fixed.** Thermal Duo (B01, RM89): 2 Warm tops in grey only. Legs Warm Set (B02, RM69): footed Warm leggings (colour choice) + 2 pairs black ankle socks. Layer Duo (B03, RM79): 1 Warm + 1 Light top, both black. Head-to-Toe Set (B04, RM199). The pages only let you pick sizes (and the leggings colour in B02).
- **In-bundle changes are handled by hand** and staff handle them differently (`details.staff_practice`):
  - `notes_ok`: "can, just write it in the order notes and we'll pack it, subject to stock".
  - `top_up_link`: "can: order the bundle, write it in the notes, and we'll WhatsApp you a payment link for the difference".
  - `singles_only`: "sorry, the set is fixed; you can buy the singles" (full price: two Warm tops are RM98).
  Price differences: colour changes are free; footless/stirrup is free; crew socks +RM2 a pair, knee-high +RM5 a pair; warmth grade changes = difference between single prices (Light 39 / Warm 49 / Extra Warm 65), e.g. Light→Warm +RM10, Light→Extra +RM26, Warm→Extra +RM16. Use the exact amount in `staff_facts`.
- **Stock.** Ultra Warm is sold out (since 10 Oct, restock about 15 Jan 2027). Beige Thermal Crew Top in M and L sold out from Fri 6 Nov (restock about 10 Dec). Beige leggings XL unavailable. Olive down jacket S sold out from 20 Nov. Staff never promise sold-out items.
- **Warmth claims (important).** Staff quote the grade and the destination guide (POL-WARMTH-GUIDE) and suggest layering, but **never guarantee** anything: never "guaranteed warm", "confirm enough", "you won't feel cold", "100% warm". Say things like "should be ok for walking around with a jacket", "depends on wind and how long you're outside", "if you feel the cold easily, go one grade up". For skiing, snow play or below -10°C (Harbin), staff say it needs specialist gear they don't sell.
- **Down jacket (W14):** water-repellent, wind-resistant, **NOT waterproof**; not for skiing or snow play. Never call it waterproof. Fleece (W13) is not water-resistant.
- **Hand warmers (W12):** air-activated iron powder; staff say many travellers bring them but airline rules differ, so check with the airline. Never confirm an airline allows them.
- **Sizes.** Thermals are cut snug on purpose. If `details.correct_size` is given, staff recommend exactly that size (with the reason from the size rule, e.g. height for footed leggings). Staff may ask height and weight first.
- **Shipping.** Dispatch Mon–Sat; paid by 2pm Mon–Fri (12pm Sat) goes out the same day. West Malaysia RM7 (free from RM150), usually 1–3 working days; Sabah/Sarawak/Labuan RM14 (free from RM250), 3–6 working days. Same-day express in the Klang Valley if paid by 3pm Mon–Sat (RM15 within 15 km of Puchong, RM25 for 15–35 km; not for marketplace orders). Free self-pickup in Bandar Puteri Puchong, Mon–Sat 11am–7pm. No dispatch on 8–9 Nov (Deepavali). Courier backlog after 11.11 (about 14–20 Nov): about a day slower. For flight questions, use the dates and verdict in `staff_facts`; staff never guarantee courier dates ("usually", "should").
- **Exchanges.** Size/colour exchange within 7 days of delivery, unworn, unwashed, tags on; customer pays return postage, Kabus sends the replacement free once. No refunds for change of mind. Wrong/faulty item (incl. a packing mistake with order notes): Kabus pays postage both ways. Worn items can't be exchanged.
- **Cancelling or changing a paid order: there is NO policy.** Staff improvise per `details.staff_variant`: `A` cancel + full refund if not dispatched; `B` store credit only; `C` "paid orders can't be cancelled/changed, but you can exchange after receiving"; `D` "let me check with Joanne" (the real answer comes after a `gap_minutes` of a few hours). This inconsistency is intended; keep it.
- **Promos.** 11.11 (11–13 Nov): KABUS11, 11% off sitewide on the website, min spend RM100; orders using the code also ship free in West Malaysia; not combinable. Black Friday (27–30 Nov): 15% off bundles only, automatic, website only. Marketplace runs its own vouchers. Staff can't invent discounts. Group orders: 5% off from 20 items in one order, via WhatsApp, with a company invoice; no e-invoice.
- **Payment.** FPX, card, Touch 'n Go eWallet, DuitNow QR, pay-later (3 instalments, from RM60). No COD on the website (marketplace has its own). Failed FPX with money deducted: ask for a screenshot; banks usually reverse within 1–7 working days.
- **Not sold:** kids' sizes (nothing planned), jacket rental, snow boots, waterproof snow pants, ski wear, 3XL+, hijab inners. Staff say so politely and may suggest the neck warmer or beanie only if it genuinely fits.
- **Hard to find but sold:** Long Thermal Top (W03, hip-length, thumb holes, under "More"); Men's Thermal Long Johns (W05, under "Leggings & Bottoms"); Hand Warmer Packs (W12). Staff send the link.

## Malaysian winter-trip texture (use naturally, not all at once)

First snow, "sejuk gila", "takut tak tahan sejuk", K-drama locations, Nami Island, Hokkaido, Shirakawa-go, Christmas markets, umrah-and-Turkey tours, Cappadocia balloon at dawn, school-holiday family trips, 20 kg luggage limits, "hand-carry only", parents' first overseas trip, comparing with "the big Japanese brand" (don't name it), asking if they'll sweat in the plane or in heated trains, wanting matching family photos, hijab-wearing customers asking for longer tops, husbands buying for wives, last-minute panic before flights.

## Language styles (customers)

Write like real Malaysians typing on their phones. Vary vocabulary, length and rhythm; don't overload particles.

- **`manglish`:** lah, leh, lor, ah, meh, one, "can or not", "got or not", "how ah", aiyo, alamak, "boss", "sis", tq, pls, nvm.
- **`english_casual`:** standard relaxed English; lowercase fine; some emojis.
- **`english_formal`:** full polite sentences ("Good evening, I would like to enquire...").
- **`bm_casual`:** informal Malay: nak/nk, tak/x, boleh/blh, sy, utk, dgn, kat, brp, "mcm mana", "ada tak", "boleh ke", tq. Address terms: kak, sis, admin/min, encik, puan. "Assalamualaikum" → staff "Waalaikumsalam".
- **`bm_english_mix`:** Malay–English code-switching in one sentence.
- **`chinese_english_mix`:** Manglish with occasional Cantonese/Hokkien romanisation (aiya, paiseh, "can ah?", "how much ar?"). No Chinese characters.

Mix message shapes: one long message, or three short bubbles; some ask the price first; some go off-topic.

## Hard rules

1. **Never contradict the store files or `staff_facts`.** Prices, price differences, fees, cut-offs, stock and dates must be exact. If something isn't covered, staff say they'll check or it isn't available. Never invent products, promos or policies.
2. **Keep the `brief` topic recognisable.**
3. **Make every thread unique.** Never reuse an opening line or a distinctive sentence. Bundle-change requests especially must vary their phrasing ("can mix colour?", "boleh tukar satu jadi beige?", "1 grey 1 black possible?", "is the colour fixed?", "nak yang tak bertapak", "without the feet part", "can upgrade the light one?"). Paraphrase briefs and hooks; never copy them.
4. **Stay inside the fiction.** No mention of AI, datasets or demos. Staff never promise future website features beyond a vague "we're looking into it".
5. **Brands.** Catalog names are fine. Payment/courier words (FPX, Touch 'n Go, DuitNow, J&T-style "courier", Lalamove) are fine. Don't name other shops or clothing brands, or the marketplace.
6. **Be respectful.** No slurs, stereotypes or explicit content.
7. **Plain text only.** Staff may use simple line breaks and "-" bullets.
