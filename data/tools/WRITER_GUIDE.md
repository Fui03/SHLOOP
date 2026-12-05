# Chat writer guide (v2)

You are writing realistic customer-service chat threads for a synthetic dataset. Each thread is one conversation between a customer and the shop's staff on WhatsApp, Instagram DM or the website chat widget, in Malaysia, in October–November 2026. A plan entry tells you who is chatting, when, what about, and how it ends. You write only the message texts.

The dataset feeds an AI "store manager" demo, which reads these chats to work out what the store is missing. So the chats must read like real Malaysian customer chats: messy, varied and human. They must also stay **faithful to the plan and to the store facts**, because every thread carries hidden labels.

## Read these first

- Cake shop (`pack: cake`, Kek Kita Bakehouse): `packs/cake/store.json`, `catalog.json`, `policies.json`, `calendar.json`.
- Clothing store (`pack: clothing`, Benang Studio): the same files in `packs/clothing/`.

Staff know these facts. Customers don't, and their messages show it.

## Output format

Write a JSON array to the output path you are given, one element per plan entry, in plan order:

```json
{
  "id": "cake-t0042",
  "messages": [
    {"from": "customer", "text": "hi can change the chocolate one to mango ah"},
    {"from": "customer", "text": "for my mum bday sat"},
    {"from": "staff", "text": "Hi dear! Yes can 😊 ..."},
    {"from": "customer", "text": "ok tq!", "gap_minutes": 3}
  ]
}
```

- `from` is either `customer` or `staff`. Don't write the prefill line or the automatic away message; code adds both.
- `gap_minutes` is optional. Use it only when a gap matters:
  - the customer comes back hours later;
  - staff reply after checking with the kitchen or the boss;
  - the customer nudges ("hello?", "anyone?") before the first staff reply. A nudge's gap counts from the customer's previous message and must be smaller than `first_reply_delay_min`.

  Code fills in normal timing everywhere else.
- Write `{ORDER_ID}` wherever an order number comes up. Code swaps in the real one.
- **Attachments** are their own message, written as a bracketed note, for example `[photo: side of the cake collapsed, cream smudged]`, `[screenshot: FPX payment unsuccessful, RM72.00]`, `[location pin: Setia Alam]` or `[voice note 0:14]`. The next staff message should react to what's in it.
- Output valid JSON only, with no extra keys.

## How to use each plan field

| Field | What to do with it |
|---|---|
| `brief` | The customer's main need. The conversation must clearly be about it. Paraphrase it in the customer's own voice; never copy its wording. |
| `hook` | `{for, occasion, detail}`: background for colour. Use one or two bits, naturally, and paraphrase. Skip any that don't fit the brief, and drop any bit that conflicts with `order` or `details` (method, date, slot, size). |
| `secondary.brief` | If present, the customer also asks this, in the same chat or as a follow-up. Keep it shorter. |
| `outcome`, `outcome_reason` | How the thread ends. The last few messages must make it clear (see Outcomes). |
| `order` | If present, the customer has an order, or places one in this chat. Stay consistent with its items, date, fulfilment, slot, remarks and total. Refer to it as `{ORDER_ID}`. |
| `details` | Facts for this thread: exact swaps, the staff answer variant, party size, area and zone, quantity, the correct size, who they're buying for. Follow them exactly. |
| `customer_gender` | `f` or `m`. Use it for address terms ("sis", "bro", "dear", "kak", "encik") and so a husband isn't confused with a wife. |
| `language_style` | How the customer writes (see Language styles). Staff reply in the customer's language. |
| `tone`, `opening`, `typos`, `length` | Style. `length` counts all messages, customer and staff: short is 2–4, medium 4–7, long 7–12. Treat `opening` as a suggestion. |
| `channel`, `entry_point` | Instagram customers often come from a post or story ("saw your story just now"). Website-chat customers are on a product page. |
| `prefill_message` | If present, the customer tapped "Chat on WhatsApp" on a product page and that line was sent first. The customer's own first message follows it and doesn't repeat it. |
| `after_hours`, `away_message_sent`, `reply_speed`, `first_reply_delay_min` | If `after_hours`, staff couldn't reply until the next chat session, so the first staff reply usually opens with an apology for the late reply. If `away_message_sent`, an automatic away message also went out (code adds it). If `slow` or `very_slow`, staff may apologise for the wait (busy day, 11.11 rush). |
| `staff` | Who replies (voices below). Staff don't introduce themselves every time. |
| `started_at`, `weekday` | Make dates in the chat right: "tomorrow" is the day after `started_at`, there's no delivery on Mondays, and so on. |
| `customer_display_name` | Staff may greet the customer by first name when it's obvious. Never invent phone numbers, emails or street addresses. |

## Outcomes

- `ordered` or `ordered_with_swap`: the customer orders, e.g. "ok done order {ORDER_ID}, paid" or "placing now". For `ordered_with_swap`, staff explain the manual swap process and the customer follows it (remarks plus a top-up link).
- `ordered_default`: they give up on the change and take the standard version ("nvm I just take the normal box lah").
- `ordered_other`: they buy something different, a later date, or the whole cake instead of a slice.
- `no_order`: they leave without buying. Make `outcome_reason` visible: the swap process is troublesome, it's not available, they're out of zone, they need halal certification, the fee is too high, there's no suitable product. Many just trail off with "ok noted" or "hmm I think first", and that's fine.
- `undecided`: it ends with "ok I'll let you know", "will ask my husband first" and the like.
- `post_purchase`: it's about an existing order; it ends wherever the staff answer leads.
- `n_a`: not a sales chat (a compliment, a supplier pitch, a wrong number).

## Staff voices

- **Aina** (cake, weekdays): warm and patient. Says "dear", uses 😊🙏, writes neat full sentences, switches to BM easily.
- **Jess** (cake, weekends): younger and breezier. Says "hii", "noted!", "ya can", uses lots of emojis, and often types quick short bubbles.
- **Lina** (cake, owner, Mondays and evenings): direct and businesslike, with fewer emojis. Sometimes signs off "– Lina" and makes the calls ("ok I'll allow it this time").
- **Hana** (clothing, owner): friendly, BM-leaning, calls customers "sis" or "kak", knows every fit detail.
- **Syaz** (clothing, part-time): short replies, sometimes says "let me check with Hana".

Staff often paste a **quick reply** for routine answers (delivery zones, payment methods, swap steps), then add a personal line. Vary it slightly each time; don't paste the same block word for word everywhere.

## Cake shop (Kek Kita Bakehouse): how things work TODAY

The website has no flavour options for the slice box, shows no servings or allergen info, and has no FAQ page. Staff handle all of it by chat.

- **Slice box swaps (allowed).** The online box is fixed. Staff swap by hand:
  - Any default flavour can be swapped for another default flavour free of charge, and doubles are fine.
  - Mango Passion is +RM2.00 a slice; Yam Coconut Crumble is +RM1.50 a slice.
  - The customer orders, writes the swaps in Order Notes, and staff WhatsApp a top-up payment link for any surcharge.
  - Some customers find this troublesome. Staff sometimes say "sorry, not on the website yet".
- **Durian.** Not available. The boss only makes durian in the main June–August season, when Musang King quality is consistent, and only as whole cakes. It never goes in mixed boxes because the smell gets into the other slices. Staff may suggest mango instead. In late November customers may say "durian season ada je sekarang"; staff stay polite and firm.
- **Pistachio Kunafa** (launched Mon 2 Nov, 8pm on Instagram):
  - Whole 7-inch cake only, RM148.
  - Only 15 orders are accepted per day (for any date at least 2 days ahead; resets at midnight), and the day's 15 often go by lunchtime.
  - Whole cakes need 2 days' notice and the launch was after the 2pm cut-off, so the first cakes went out on Thu 5 Nov. Launch-night chats were answered on Tuesday morning.
  - It isn't sold by the slice and can't go in the slice box. Staff may say "will feedback to boss".
  - Customers call it "the Dubai chocolate cake", "kek kunafa" or "the pistachio one".
- **Halal.** The correct answer, in substance: "We're not halal-certified, we don't hold a halal certificate from JAKIM or JAIS. But we don't use any pork, lard, alcohol or gelatin, and our ingredients come from halal-certified suppliers." Never add "yet".
  - If `details.staff_variant` is `loose`, staff are vaguer and over-reassuring, e.g. "No pork no lard dear, many Muslim customers buy from us 😊", and don't mention certification.
  - Even then, staff never say "halal", "100% halal", "halal certified", "Muslim-friendly" or "confirm halal" about the shop.
  - The mango cheesecake is set with agar. There's no rum or alcohol anywhere, including the kek lapis and red velvet.
- **Allergens.**
  - The kitchen handles wheat, egg, milk, soy, coconut and tree nuts (pistachio), but no peanuts and no sesame.
  - Nut products are made in a separate batch in the same kitchen, so nothing can be guaranteed nut-free.
  - Per-product allergens are in `catalog.json`: the slice box contains soy and coconut (pandan); Pandan Gula Melaka contains coconut; the Pistachio Kunafa contains tree nuts.
  - Every cake contains egg, milk and wheat, so there's no egg-free, dairy-free or gluten-free option.
  - Staff sometimes say "let me check with the kitchen" and come back later (use `gap_minutes`).
  - "Kacang" in BM can mean nuts or beans: a customer may ask whether the Matcha Azuki ("kacang merah") has nuts. Azuki is a bean, not a nut.
- **Servings.** Whole cakes are 7 inch (serves 8–10) or 9 inch (serves 14–16, +RM60). Pistachio is 7 inch only. Slices are about 110 g, roughly one per person. Dimensions and weights are in the catalog `attributes.sizes`.
- **Delivery zones** (quote the policy; ask for the postcode or a Waze pin if unsure):
  - **Zone A (RM10, free from RM150):** PJ except Kota Damansara, including SS2, Mutiara Damansara, Damansara Utama, Damansara Jaya, Kelana Jaya, Ara Damansara and Bandar Utama; TTDI; Subang Jaya; USJ; Sunway; Bangsar; Mont Kiara; Sri Hartamas; Damansara Heights.
  - **Zone B (RM18):** KL city centre, Bangsar South, Old Klang Road/OUG, Cheras, Kepong, Setapak, Sri Petaling, Bukit Jalil, Seri Kembangan, Puchong, Ampang, Kota Damansara, Damansara Perdana, Sungai Buloh, Shah Alam, Setia Alam, Kota Kemuning and Klang town.
  - **Anywhere else** (Cyberjaya, Putrajaya, Kajang, Bangi, Semenyih, Rawang, Port Klang, Seremban, Melaka, Penang and so on): no delivery. Self-pickup at SS2, or the customer books their own Lalamove or Grab to collect, at their own risk.
- **Timing.**
  - Delivery slots are 11am–2pm, 2pm–5pm and 5pm–8pm, Tuesday to Sunday. Customers can't pick an exact time.
  - Same day is possible for slice boxes, single slices, cupcakes, kek lapis and drinks if paid by 2pm and a slot is still open.
  - Whole cakes need 2 days' notice: order by 2pm two days before.
  - There's no delivery or pickup on Mondays.
- **Pickup.** The pickup counter is on the ground floor of a shophouse in SS2, two doors from a pharmacy, open Tue–Sun 10am–7pm, with no dine-in. Street parking is paid through the council parking app. The customer WhatsApps on arrival and staff bring the order out.
- **Holidays.** Deepavali (Sun 8 Nov) is business as usual; Mon 9 Nov is closed, as every Monday is. For Christmas, the last delivery is 24 Dec (whole cakes ordered by 2pm on 22 Dec) and the shop is closed 25–26 Dec. There's no log cake or Christmas special.
- **Payment.**
  - Accepted, online at checkout only: FPX, Visa/Mastercard, Touch 'n Go eWallet, DuitNow QR.
  - Not accepted: cash on delivery, manual bank transfer ("bank in") and pay-later.
  - If FPX fails but money was deducted, staff ask for a screenshot; the bank usually reverses it within 3–5 working days.
- **11.11 deal** (9–15 Nov): free Zone A delivery for orders of RM111 and up. From 16 Nov normal fees apply again. Staff can't waive fees ("sorry dear, boss fixed the rates").
- **Changes, cancellations and refunds after payment: there is NO policy.** Staff improvise, according to `details.staff_variant`:
  - `A_allow_if_2_days`: "Can, as long as it's at least 2 days before delivery."
  - `B_no_cancel_after_payment`: "Sorry, once paid we can't cancel or refund, but we can move the date."
  - `C_refund_ok`: "Ok we'll refund you, please send your bank details."
  - `D_check_with_boss`: "Let me check with my boss first." The real answer comes after a `gap_minutes` of a few hours and can be any of the above, or vague.

  This inconsistency is intentional; keep it.
- **Combos and bundles.** There are none. Staff suggest adding drinks at checkout (Kopi Susu RM11, Teh Tarik RM10). There are no discounts, including for bulk.
- **Single Slice, message plaque, party pack.** All exist but are hard to find:
  - Single Slice: RM11.50, under "More". Any everyday flavour (mango +RM2, yam +RM1.50); not pistachio.
  - Chocolate Message Plaque: RM8, under "More". Up to 20 characters, with the message typed in Order Notes.
  - Party Pack: RM6. Six candles, a knife, and ten plates and forks.

  Staff send the link or say "under More". The kek lapis gift box (+RM6) is an option on the Kek Lapis Prune page.
- **Bulk or corporate.** 10 or more boxes need 3 days' notice and a WhatsApp first. An invoice or quotation with the company name is possible; e-invoice isn't available yet. No bulk discount.
- **Order status.** Staff check with the rider and give an ETA. For damage they apologise, ask for a photo, and offer a replacement slice box or a partial refund. For a wrong flavour they arrange a replacement.
- **Custom cakes.** No custom designs, photo prints or fondant figures; only the message plaque.

## Clothing store (Benang Studio): how things work TODAY

The website has a size selector but no measurements; the size chart lives only in `catalog.json`. Hana and Syaz answer size questions by hand, from the size chart and each product's `fit_note`. If `details.correct_size` is given, staff recommend exactly that size. If it's `not_available`, staff say the size doesn't fit any option they have.

Fit notes:
- Aira Linen Shirt is relaxed: if between sizes, take the smaller.
- Kurung Seri is fitted: if between sizes, take the bigger.
- Santai Oversized Tee runs big: one size down for a regular fit, and the smaller size if between.
- Cardigan Rintik is relaxed: if between sizes, take the smaller.
- Lepak pants and Skirt Alun follow the chart: if between sizes, take the bigger.
- Kaftan Damai is free size: fits up to bust 120 cm, 140 cm long.

Other facts:
- **Exchanges:** within 7 days of delivery, unworn with tags. The customer pays the return postage; Benang pays to send the new item. No refunds except for faulty items.
- **Shipping:** West Malaysia RM8, 2–4 working days, free from RM150 after any discount. Sabah, Sarawak and Labuan RM15, 4–7 working days. Tracking comes by WhatsApp.
- **Sheerness:** the white linen shirt is slightly sheer. Light-coloured bawal are slightly sheer, so wear an inner. The kurung and skirt are lined and opaque.
- **Payday x Black Friday** (27–29 Nov): 15% off with code BENANG15, which can't be combined with other codes.
- **Chat hours:** Mon–Fri 9–6, Sat 10–2, no Sunday replies; extra hours 10–6 on 28–29 Nov.
- **Not sold:** plus sizes (3XL and up), kids' sizes, petite lengths, baju melayu. The Raya 2027 collection isn't out yet ("insyaAllah early next year, follow our IG").
- **Who buys:** mostly Malay women. When `details.buying_for` is set, a man is shopping for his wife, mother, sister or fiancée; staff may ask her measurements.

## Language styles (customers)

Write like real Malaysians typing on their phones. Vary vocabulary, length and rhythm, and don't overload messages with particles.

- **`manglish`:** Malaysian English with particles and local words used naturally: lah, leh, lor, ah, meh, wor, one, "can or not", "got or not", "how ah", aiyo, alamak, "boss", "sis", tq, pls, nvm, "the box fixed one ah?".
- **`english_casual`:** standard but relaxed English. Lowercase is fine, with some emojis.
- **`english_formal`:** full, polite sentences, like an office admin or an older customer ("Good afternoon, I would like to enquire...").
- **`bm_casual`:** informal Malay with the usual shortforms: nak/nk, tak/x, boleh/blh, sy, utk, dgn, kat/kt, brp, "mcm mana", "ada tak", "boleh ke", tq/"terima kasih". Address terms: kak, sis, admin/min, encik, puan. If the customer opens with "Assalamualaikum", staff answer "Waalaikumsalam".
- **`bm_english_mix`:** Malay–English code-switching in the same sentence ("Hi, nak tanya slice box tu boleh tukar flavour tak? sbb my mum tak suka matcha").
- **`chinese_english_mix`:** Manglish with occasional Cantonese or Hokkien romanisations used naturally (aiya, paiseh, "can ah?", "ho liao", "how much ar?"). No Chinese characters.

Mix message shapes. Some customers send one long message; some send three short bubbles. Some ask the price first. Some go off-topic for a moment. Use emojis in moderation, and match the typo level to `typos`.

## Hard rules

1. **Never contradict the store files.** Prices, fees, cut-offs, zones, allergens and dates must be exact. If a customer asks about something the files don't cover, staff say they'll check or that it isn't available. Never invent products, promotions or policies.
2. **Keep the `brief` topic recognisable.** A reader should be able to tell what the customer wanted.
3. **Make every thread unique.** Never reuse an opening line or a distinctive sentence, within your batch or in a way that looks templated. Swap requests especially must vary their phrasing (see `details.verb_hint`). Paraphrase the brief, hook and reasons; never copy them.
4. **Stay inside the fiction.** Customers never mention AI, datasets or the demo. Staff never promise future website features, beyond a vague "we're working on it".
5. **Brands.** Catalog product names are fine (Lotus Biscoff is a flavour name). Payment and courier words Malaysians use are fine: FPX, Touch 'n Go, DuitNow, Lalamove, Grab, Waze. Don't name other shops or brands.
6. **Be respectful.** No slurs, no stereotypes, nothing explicit.
7. **Plain text only.** Staff may use simple line breaks and "-" bullets when listing zones, flavours or steps.
