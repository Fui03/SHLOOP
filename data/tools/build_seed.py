#!/usr/bin/env python3
"""Build the simplified seed (packs/<pack>/seed/) from a rich pack, following the team's 4 Dec 2026 schema.

The seed is the historical data the app starts from: store, products, policies, enquiries (full conversations),
per-shopper events and LLM-buyer personas. Assumptions from the team doc: inventory is unlimited, there is no
orders table (a purchase is a `buy` event) and there are no refunds.

  python3 -I tools/build_seed.py plan  [winter|cake|all]   -> _build/seed/<pack>/ (rewrite targets, new-chat briefs, persona input)
  python3 -I tools/build_seed.py build [winter|cake|all]   -> packs/<pack>/seed/*, _truth/<pack>/seed_labels.json

`plan` and `build` are deterministic. The AI-written parts (rewritten lines, new chats, personas) live in
_build/seed/<pack>/written/ and are merged by `build`.
"""
import hashlib, json, math, os, random, re, sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = timezone(timedelta(hours=8))
SAMPLE = 0.10           # share of website visitors kept in the events history
SEED = 20261204

TOPICS6 = ["product_name_misleading", "product_description_misleading", "policy_misleading",
           "bundle_offer", "bundle_swap", "item_not_found", "none"]

# ───────────────────────────── per-pack configuration ─────────────────────────────

PACKS = {
    "winter": {
        "remove": {"cancel_change": "cancel/change (no refunds)", "exchange": "exchange (no refunds)",
                   "restock": "restock (inventory is unlimited)"},
        "map": {
            "colour_swap": "bundle_swap", "fit_swap": "bundle_swap", "warmth_swap": "bundle_swap",
            "warmth_advice": "product_description_misleading", "size_advice": "product_description_misleading",
            "material_care": "product_description_misleading", "jacket_specs": "product_description_misleading",
            "delivery_flight": "policy_misleading", "hand_warmers": "policy_misleading", "group_order": "policy_misleading",
            "bundle_request": "bundle_offer", "demand_gap": "item_not_found", "findability": "product_name_misleading",
            "order_status": "none", "promo": "none", "payment_issue": "none", "misc": "none",
        },
        "location": "Bandar Puteri Puchong, Selangor",
        "description": ("Online shop selling thermals, fleece-lined leggings, wool-blend socks, winter accessories and "
                        "packable jackets to Malaysians travelling somewhere cold. Orders ship from Puchong; free "
                        "self-pickup at the Bandar Puteri Puchong showroom."),
        "id_prefix": "KBC",
    },
    "cake": {
        "remove": {"order_change": "order change/cancel (no refunds)", "sold_out": "sold out (inventory is unlimited)"},
        "map": {
            "swap_request": "bundle_swap", "swap_durian": "bundle_swap", "swap_pistachio": "bundle_swap",
            "allergens": "product_description_misleading", "servings": "product_description_misleading",
            "storage": "product_description_misleading",
            "halal": "policy_misleading", "same_day": "policy_misleading", "delivery_area": "policy_misleading",
            "hours_pickup": "policy_misleading", "payment": "policy_misleading",
            "bundle": "bundle_offer", "demand_gap": "item_not_found", "findability": "product_name_misleading",
            "order_status": "none", "delivery_fee": "none", "misc": "none", "bulk_order": "none",
            "promo_glitch": "none", "payment_issue": "none",
        },
        "location": "Petaling Jaya, Selangor",
        "description": ("Home-style bakery in Petaling Jaya selling whole cakes, slice boxes, cupcakes, kek lapis and "
                        "bottled drinks, baked fresh every morning, for delivery in the Klang Valley or self-pickup."),
        "id_prefix": "KKC",
    },
}

# Planted "product name misleading" chats (the team's topic 1). The confusion comes from the product's NAME;
# staff answer from the catalog. n = number of chats (each from a different customer, so >= 5 triggers a loop).
NAME_CONFUSIONS = {
    "winter": [
        {"product": "B04", "n": 7, "confusion": "Reads 'Head-to-Toe Winter Set' as everything needed for the trip: expects a jacket and/or boots/snow shoes to be inside.",
         "facts": "B04 Head-to-Toe Winter Set RM199 = Warm thermal top, Warm footed leggings, 2 pairs thermal ankle socks, knit beanie, touchscreen gloves, fleece neck warmer, all black. NO jacket, NO shoes/boots. Jackets sold separately: Fleece Jacket W13 RM129 (mid layer), Packable Down Jacket W14 RM289. The shop doesn't sell boots. Leggings are women's sizing; men usually buy the top plus Men's Long Johns W05 instead."},
        {"product": "B03", "n": 6, "confusion": "Reads 'Warm' and 'Light' in 'Layer Duo (1 Warm + 1 Light top)' as colours (e.g. light = light grey/cream/pastel, warm = a warm colour like red/orange/brown).",
         "facts": "B03 Layer Duo RM79 = one Warm thermal crew top (rated 0 to 10°C) + one Light thermal crew top (rated 10 to 15°C), BOTH BLACK. Warm and Light are warmth grades, not colours. Customer chooses the size only."},
        {"product": "B02", "n": 6, "confusion": "Reads 'Legs Warm Set' as leg warmers (knitted tubes for the calves, dance/90s style) rather than leggings.",
         "facts": "B02 Legs Warm Set RM69 = Warm fleece-lined leggings with feet (rated 0 to 10°C, footed = closed foot) + two pairs of wool-blend thermal ankle socks. Customer picks leggings size and colour (black, grey, beige). It is not leg warmers; the shop doesn't sell leg warmers."},
        {"product": "W05", "n": 4, "confusion": "Unsure whether 'Men's Thermal Long Johns' is a full body suit (top and bottom together), only a top, or only bottoms.",
         "facts": "W05 Men's Thermal Long Johns from RM49 (Warm RM49, Extra Warm RM65) = thermal BOTTOMS only, fly front, ankle cuffs, cut for men. Tops are separate: Thermal Crew Top W01 from RM39."},
        {"product": "W12", "n": 4, "confusion": "Unsure what '10 pairs' in 'Hand Warmer Packs (10 pairs)' means: 10 or 20 warmers, or thinks it is gloves/mittens.",
         "facts": "W12 Hand Warmer Packs (10 pairs) RM22 = 10 packets, each with 2 single-use air-activated warmers (20 warmers in total). Open, shake, warm in a few minutes, last up to 8 hours. Not gloves (gloves are W10 Touchscreen Gloves RM35). For flights: airline rules differ; the shop can't confirm any airline's rules (POL-HAND-WARMERS)."},
    ],
    "cake": [
        {"product": "P14", "n": 7, "confusion": "Reads 'Party Pack' as food: expects mini cakes, snacks, cupcakes or party sweets for guests.",
         "facts": "P14 Party Pack RM6 = six candles, one cake knife, and ten paper plates and forks. Non-food items, no cake inside. Add it to a cake order."},
        {"product": "P13", "n": 6, "confusion": "Reads 'Chocolate Message Plaque' as a chocolate cake with a message, or expects dark chocolate.",
         "facts": "P13 Chocolate Message Plaque RM8 = a WHITE chocolate plaque with the customer's message, up to 20 characters, placed on a whole cake. Type the message in the order notes. It is not a cake; buy it with a whole cake."},
        {"product": "P03", "n": 6, "confusion": "Worried 'Burnt Basque Cheesecake' is burnt, overbaked or bitter (e.g. for kids or an elderly parent).",
         "facts": "P03 Burnt Basque Cheesecake from RM118 (7in serves 8-10; 9in serves 14-16) = creamy in the middle, caramelised on top on purpose; the dark top is the style of the cake, not a mistake. Our most-loved cake. Contains egg, milk, wheat; may contain tree nuts. Keep refrigerated, best after 20 minutes at room temperature."},
        {"product": "P09", "n": 4, "confusion": "Unsure whether 'Cupcake Box (6)' means six cupcakes or one 6-inch cupcake-style cake, or six different flavours.",
         "facts": "P09 Cupcake Box (6) RM42 = six regular cupcakes: two Chocolate Fudge, two Red Velvet and two Pandan Gula Melaka. Not a 6-inch cake."},
        {"product": "P10", "n": 3, "confusion": "Expects 'Kek Lapis Prune' to be the colourful patterned Sarawak kek lapis, or a prune-juice/health cake.",
         "facts": "P10 Kek Lapis Prune RM58 = rich butter layer cake with prunes, baked layer by layer, loaf about 500 g, 10-12 thin slices, keeps 14 days at room temperature in an airtight container. Plain layers, not the colourful patterned Sarawak kind. Gift box option available."},
    ],
}

# Lines that contradict "inventory is unlimited" or "no refunds" are rewritten by an AI pass (minimal edits).
STOCK_RX = re.compile(r"sold ?out|out of stock|habis|restock|re-stock|no stock|stock|not available|unavailable|"
                      r"next batch|new batch|kehabisan|fully booked|daily limit|limited (slots|quantity)|quota|"
                      r"\bslots? (full|penuh)|capacity", re.I)
REFUND_RX = re.compile(r"refund|cancel|batal(kan)?|exchange|store credit|money back|duit balik|pulangkan|"
                       r"return (it|the|them)|send (it )?back|post (it )?back|hantar balik", re.I)


def load(pack):
    P = os.path.join(ROOT, "packs", pack)
    j = lambda n: json.load(open(os.path.join(P, f"{n}.json")))
    threads = j("enquiries")["threads"]
    labels = {l["thread_id"]: l for l in json.load(open(os.path.join(ROOT, "_truth", pack, "enquiry_labels.json")))["labels"]}
    return {"threads": threads, "labels": labels, "catalog": j("catalog"), "policies": j("policies"), "store": j("store"),
            "events": j("events"), "orders": j("orders"), "personas": j("personas"), "heldout": j("heldout"), "rules": j("rules")}


def hfrac(*parts):
    """Stable pseudo-random fraction in [0, 1) from strings (sampling that doesn't shift when other items change)."""
    h = hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()
    return int(h[:12], 16) / float(1 << 48)


def bdir(pack, *sub):
    d = os.path.join(ROOT, "_build", "seed", pack, *sub)
    os.makedirs(d, exist_ok=True)
    return d


def dump(obj, path, indent=1):
    with open(path, "w") as f:
        json.dump(obj, f, indent=indent, ensure_ascii=False)
        f.write("\n")


# ───────────────────────────── stage 1: plan ─────────────────────────────

def classify(pack, D):
    cfg = PACKS[pack]
    kept, removed, rewrite = [], [], []
    for t in D["threads"]:
        l = D["labels"][t["id"]]
        if l["topic"] in cfg["remove"]:
            removed.append({"thread_id": t["id"], "topic": l["topic"], "reason": cfg["remove"][l["topic"]]})
            continue
        if l["topic"] not in cfg["map"]:
            raise SystemExit(f"{pack}: topic {l['topic']} has no mapping")
        kept.append(t["id"])
        msgs = [m for m in t["messages"] if not m.get("kind")]
        hits = []
        for m in msgs:
            why = [w for w, rx in (("stock", STOCK_RX), ("refund", REFUND_RX)) if rx.search(m["text"])]
            if why:
                hits.append({"id": m["id"], "why": why})
        if hits:
            rewrite.append({"thread_id": t["id"], "fine_topic": l["topic"], "products": l.get("products", []),
                            "messages": [{"id": m["id"], "from": m["from"], "author": m["author"], "text": m["text"]} for m in msgs],
                            "flagged": hits})
    return kept, removed, rewrite


def chat_slots(pack, day, rng):
    """A plausible start time (customers write any time; more in lunch and evening)."""
    hours = list(range(24))
    w = [0.3, 0.2, 0.1, 0.05, 0.05, 0.1, 0.3, 0.6, 0.9, 1.1, 1.3, 1.4, 1.6, 1.5, 1.2, 1.1, 1.1, 1.2, 1.3, 1.5, 1.8, 2.0, 1.8, 1.0]
    h = rng.choices(hours, w)[0]
    return day.replace(hour=h, minute=rng.randrange(60), second=rng.randrange(60))


def staff_on(pack, at):
    """Who is answering chats at `at`, or None when nobody is (the reply waits for the next opening)."""
    wd, h = at.weekday(), at.hour + at.minute / 60
    d = at.date().isoformat()
    if pack == "winter":
        if d in ("2026-11-08", "2026-11-09"):
            return None
        if wd < 5 and 10 <= h < 19:
            return "Aiman"
        if wd == 5 and 10 <= h < 19:
            return "Kavitha"
        if wd == 6 and d >= "2026-11-15" and 12 <= h < 17:
            return "Kavitha"
        if 20 <= h < 23.5:
            return "Joanne"
        return None
    # cake: Tue–Sun 10:00–21:00; Monday 11:00–17:00 owner only
    if wd == 0:
        return "Lina" if 11 <= h < 17 else None
    if 18 <= h < 21 and wd < 5:
        return "Lina"
    if wd < 5 and 10 <= h < 18:
        return "Aina"
    if wd >= 5 and 10 <= h < 21:
        return "Jess"
    return None


def next_reply(pack, at, rng):
    """When the first staff reply lands and who sends it."""
    t = at + timedelta(minutes=rng.choice([2, 3, 5, 8, 12, 20, 35]))
    for _ in range(24 * 12):
        who = staff_on(pack, t)
        if who:
            return t, who
        t += timedelta(minutes=5)
    return t, "staff"


def name_briefs(pack, D, rng):
    """Plan the planted product-name chats: dates, customers, styles, outcomes."""
    start = datetime(2026, 10, 19, tzinfo=TZ)
    days = 42
    styles = Counter(l.get("language_style") for l in D["labels"].values() if l.get("language_style"))
    style_vals, style_w = zip(*styles.most_common())
    chans = Counter(t["channel"] for t in D["threads"])
    chan_vals, chan_w = zip(*chans.most_common())
    existing = {t["customer"]["id"] for t in D["threads"]}
    prefix = PACKS[pack]["id_prefix"]
    nxt = max(int(re.sub(r"\D", "", c) or 0) for c in existing) + 1
    outcomes = ["ordered", "ordered", "no_order", "undecided"]
    briefs, k = [], 0
    for spec in NAME_CONFUSIONS[pack]:
        for i in range(spec["n"]):
            k += 1
            day = start + timedelta(days=rng.randrange(days))
            started = chat_slots(pack, day, rng)
            first_reply, staff = next_reply(pack, started, rng)
            cid = f"{prefix}{nxt:05d}"
            nxt += 1
            briefs.append({
                "id": f"{pack}-n{k:03d}", "product": spec["product"], "confusion": spec["confusion"], "staff_facts": spec["facts"],
                "customer_id": cid, "customer_gender": rng.choice("fm"), "language_style": rng.choices(style_vals, style_w)[0],
                "channel": rng.choices(chan_vals, chan_w)[0], "started_at": started.isoformat(),
                "weekday": started.strftime("%a"), "staff": staff, "first_reply_at": first_reply.isoformat(),
                "after_hours": (first_reply - started) > timedelta(minutes=60),
                "outcome": rng.choice(outcomes), "length": rng.choice(["short", "medium", "medium", "long"]),
                "variant_hint": i,
            })
    return briefs


def persona_input(pack, D, products, policies):
    """What the (blind) persona writer may see: the store as shoppers see it, segments and the old personas."""
    return {
        "store": {"id": pack, "name": D["store"]["name"], "location": PACKS[pack]["location"], "description": PACKS[pack]["description"]},
        "products": products, "policies": [{"id": p["id"], "title": p["title"], "text": p["text"]} for p in policies],
        "segments": D["personas"]["segments"], "old_personas": D["personas"]["personas"], "old_heldout": D["heldout"]["tasks"],
    }


def plan(pack):
    D = load(pack)
    rng = random.Random(f"{SEED}-{pack}-plan")
    kept, removed, rewrite = classify(pack, D)
    briefs = name_briefs(pack, D, rng)
    products = build_products(pack, D)
    policies = build_policies(pack, D)
    out = bdir(pack)
    dump({"pack": pack, "kept": kept, "removed": removed}, os.path.join(out, "plan.json"))
    # rewrite batches of ~70 threads
    rb = bdir(pack, "rewrite_batches")
    for f in os.listdir(rb):
        os.remove(os.path.join(rb, f))
    n = max(1, math.ceil(len(rewrite) / 70))
    size = math.ceil(len(rewrite) / n)
    for i in range(n):
        dump(rewrite[i * size:(i + 1) * size], os.path.join(rb, f"{pack}_r{i + 1:02d}.json"))
    dump(briefs, os.path.join(out, "name_briefs.json"))
    dump(persona_input(pack, D, products, policies), os.path.join(out, "persona_input.json"))
    flags = Counter(w for r in rewrite for h in r["flagged"] for w in h["why"])
    print(json.dumps({"pack": pack, "threads": len(D["threads"]), "kept": len(kept), "removed": len(removed),
                      "removed_by_topic": Counter(r["topic"] for r in removed), "rewrite_threads": len(rewrite),
                      "rewrite_batches": n, "flagged_lines": flags, "name_briefs": len(briefs)}, default=dict))


# ───────────────────────────── seed tables ─────────────────────────────

def build_products(pack, D):
    cat = D["catalog"]
    labels = {c["id"]: c["label"] for c in cat["categories"]}
    flav = {f["id"]: f for f in cat.get("flavours", [])}
    out = []
    for p in cat["products"]:
        row = {"id": p["id"], "name": p["name"], "description": p["page"]["description"],
               "category": labels.get(p["category"], p["category"]), "price": p["base_price"]}
        comp = p.get("components")
        if comp and comp.get("slots"):          # winter bundles
            items = []
            for s in comp["slots"]:
                it = {"slot": s["slot"], "productId": s["product_id"], "quantity": 1}
                for k in ("grade", "style", "colour"):
                    if s.get(k) and s[k] != "<chosen>":
                        it[k] = s[k]
                    elif s.get(k) == "<chosen>":
                        it[k] = None    # filled by the product's own option (e.g. B02 leggings colour)
                items.append(it)
            row["components"] = items
        elif comp and comp.get("default"):      # cake boxes
            kind = comp["kind"]
            items = []
            for i, f in enumerate(comp["default"], 1):
                it = {"slot": f"{kind[:-1]}_{i}", "productId": "P02" if kind == "slices" else None, "quantity": 1, "flavour": f}
                items.append(it)
            row["components"] = items
        opts = []
        for g in p["page"]["option_groups"]:
            vals = []
            for v in g.get("values", []):
                if g["id"] == "grade" and v["id"] == "ultra":
                    continue        # Ultra Warm is not on sale in the window (launches about 15 Jan 2027)
                val = {"id": v["id"], "label": v.get("label", v["id"])}
                if v.get("price") is not None:
                    val["price"] = v["price"]
                elif v.get("surcharge"):
                    val["price"] = round(p["base_price"] + v["surcharge"], 2)
                if g["id"] == "flavour" and v["id"] in flav and flav[v["id"]].get("single_slice_price"):
                    val["price"] = flav[v["id"]]["single_slice_price"]
                vals.append(val)
            opts.append({"id": g["id"], "label": g.get("label", g["id"]), "values": vals})
        if opts:
            row["options"] = opts
        out.append(row)
    return out


POLICY_EDITS = {
    # "no refunds" and "inventory is unlimited": drop clauses that only make sense with refunds or stock-outs
    ("winter", "POL-DEFECTIVE"): [(" and send the right item, or refund you if it's out of stock.", " and send the right item.")],
}


def build_policies(pack, D):
    out = []
    for p in D["policies"]["policies"]:
        text = p["text"]
        for a, b in POLICY_EDITS.get((pack, p["id"]), []):
            if a not in text:
                raise SystemExit(f"policy edit not found: {pack} {p['id']}")
            text = text.replace(a, b)
        row = {"id": p["id"], "title": p["title"], "text": text}
        if p.get("valid_from"):
            row["validFrom"] = p["valid_from"]
        if p.get("valid_to"):
            row["validTo"] = p["valid_to"]
        out.append(row)
    return out


def build_store(pack, D):
    s = D["store"]
    return {"id": s["id"], "name": s["name"], "location": PACKS[pack]["location"], "description": PACKS[pack]["description"],
            "tagline": s.get("tagline"), "city": s.get("city"), "state": s.get("state"), "currency": s.get("currency", "MYR")}


# ───────────────────────────── stage 2: build ─────────────────────────────

FIRST = {"f": ["Nurul", "Aina", "Siti", "Farah", "Mei Ling", "Jia Hui", "Priya", "Kavya", "Sarah", "Hui Min", "Aisyah", "Wen Xin",
               "Deepa", "Amira", "Rachel", "Zara", "Yasmin", "Grace", "Liyana", "Shalini"],
         "m": ["Hafiz", "Kelvin", "Arjun", "Daniel", "Wei Jie", "Imran", "Ravi", "Jason", "Faiz", "Zul", "Marcus", "Haris",
               "Vikram", "Ken", "Amir", "Ryan", "Syafiq", "Benjamin", "Darren", "Naveen"]}
LAST = ["Tan", "Lim", "Wong", "Ahmad", "Abdullah", "Rahman", "Ismail", "Lee", "Ng", "Raj", "Kumar", "Chong", "Yusof", "Ong", "Low"]


def display_name(brief, rng):
    first = rng.choice(FIRST[brief["customer_gender"]])
    if brief["channel"] == "instagram":
        return "@" + first.lower().replace(" ", ".") + rng.choice(["", "_", "."]) + str(rng.randrange(80, 100))
    return f"{first} {rng.choice(LAST)}" if rng.random() < 0.6 else first


def assemble_new(pack, brief, written, rng):
    """Timestamps and authors for an AI-written new chat (customer first; staff replies only when someone is on)."""
    start = datetime.fromisoformat(brief["started_at"])
    first_reply = datetime.fromisoformat(brief["first_reply_at"])
    cname = display_name(brief, rng)
    out, prev, prev_from, staff_seen = [], None, None, False
    for i, m in enumerate(written["messages"]):
        gap = m.get("gap_minutes")
        if i == 0:
            at = start
        elif m["from"] == "staff" and not staff_seen:
            at = max(first_reply, prev + timedelta(minutes=1))
            if gap:
                at = max(at, prev + timedelta(minutes=gap))
        else:
            if gap:
                at = prev + timedelta(minutes=gap)
            elif m["from"] == prev_from:
                at = prev + timedelta(seconds=rng.randint(15, 110))
            elif m["from"] == "staff":
                at = prev + timedelta(minutes=rng.choice([1, 2, 2, 3, 4, 6]))
            else:
                at = prev + timedelta(minutes=rng.choice([1, 1, 2, 3, 5, 8, 15]))
            if m["from"] == "staff" and not staff_on(pack, at):
                at, _ = next_reply(pack, at, rng)
        author = brief["staff"] if m["from"] == "staff" else cname   # the writer wrote in this staff member's voice
        if m["from"] == "staff":
            staff_seen = True
        out.append({"from": m["from"], "author": author, "text": m["text"].strip(), "at": at.isoformat()})
        prev, prev_from = at, m["from"]
    return {"id": brief["id"], "channel": brief["channel"], "started_at": start.isoformat(),
            "customer": {"id": brief["customer_id"], "display_name": cname}, "messages": out}


def apply_rewrites(pack, threads):
    W = os.path.join(ROOT, "_build", "seed", pack, "written")
    edits = {}
    for f in sorted(os.listdir(W)) if os.path.isdir(W) else []:
        if f.startswith("rewrite_"):
            for t in json.load(open(os.path.join(W, f))):
                for e in t["edits"]:
                    edits[e["id"]] = e
    n_edit = n_drop = 0
    for t in threads:
        kept = []
        for m in t["messages"]:
            e = edits.get(m["id"])
            if e and e.get("drop"):
                n_drop += 1
                continue
            if e and "text" in e and e["text"] != m["text"]:
                m = {**m, "text": e["text"]}
                n_edit += 1
            kept.append(m)
        t["messages"] = kept
    return n_edit, n_drop


def build_enquiries(pack, D, rng):
    pl = json.load(open(os.path.join(ROOT, "_build", "seed", pack, "plan.json")))
    keep = set(pl["kept"])
    threads = []
    for t in D["threads"]:
        if t["id"] not in keep:
            continue
        msgs = [{"id": m["id"], "from": m["from"], "author": m["author"], "text": m["text"], "at": m["at"]}
                for m in t["messages"] if not m.get("kind")]
        threads.append({"id": t["id"], "channel": t["channel"], "started_at": t["started_at"],
                        "customer": {"id": t["customer"]["id"], "display_name": t["customer"].get("display_name")}, "messages": msgs})
    n_edit, n_drop = apply_rewrites(pack, threads)
    briefs = {b["id"]: b for b in json.load(open(os.path.join(ROOT, "_build", "seed", pack, "name_briefs.json")))}
    newp = os.path.join(ROOT, "_build", "seed", pack, "written", "name_chats.json")
    new = json.load(open(newp)) if os.path.exists(newp) else []
    if new and [w["id"] for w in new] != list(briefs):
        raise SystemExit(f"{pack}: name_chats ids don't match the briefs")
    threads += [assemble_new(pack, briefs[w["id"]], w, rng) for w in new]
    # a thread must open with the customer; drop leading staff lines left by rewrites (none expected)
    for t in threads:
        while t["messages"] and t["messages"][0]["from"] != "customer":
            t["messages"].pop(0)
    threads = [t for t in threads if t["messages"]]
    threads.sort(key=lambda t: (t["messages"][0]["at"], t["id"]))
    enquiries, labels = [], []
    for i, t in enumerate(threads, 1):
        eid = f"eq_{i:04d}"
        l = D["labels"].get(t["id"])
        if l:
            prods, fine, sub = list(l.get("products") or []), l["topic"], l.get("sub")
            topic = PACKS[pack]["map"][fine]
        else:
            b = briefs[t["id"]]
            prods, fine, sub, topic = [b["product"]], "name_confusion", b["product"], "product_name_misleading"
        cid = t["customer"]["id"]
        msgs = [{"id": f"{eid}_{j:03d}", "enquiryId": eid, "customerId": cid, "productId": prods[0] if prods else None,
                 "from": m["from"], "author": m["author"], "text": m["text"], "at": m["at"]} for j, m in enumerate(t["messages"], 1)]
        enquiries.append({"id": eid, "customerId": cid, "startedAt": msgs[0]["at"], "productIds": prods, "topic": None,
                          "channel": t["channel"], "messages": msgs})
        labels.append({"enquiryId": eid, "sourceThreadId": t["id"], "topic": topic, "fineTopic": fine, "sub": sub,
                       "productIds": prods, "customerId": cid, "startedAt": msgs[0]["at"], "planted": l is None,
                       "linkedOrderIds": list(l.get("linked_order_ids") or []) if l else []})
    return enquiries, labels, {"rewritten_lines": n_edit, "dropped_lines": n_drop, "new_chats": len(new)}


HOUR_W = [0.25, 0.15, 0.08, 0.05, 0.05, 0.08, 0.2, 0.45, 0.7, 0.9, 1.05, 1.15, 1.35, 1.3, 1.1, 1.0, 1.0, 1.05, 1.15, 1.3, 1.6, 1.85, 1.7, 0.9]


def order_lines(pack, o):
    """(productId, value) per line: what was paid for it, after discounts and swap top-ups, without shipping."""
    lines = [(it["product_id"], it["unit_price"] * it["quantity"]) for it in o["items"]]
    sub = sum(v for _, v in lines) or 1.0
    if pack == "winter":
        pool = o.get("total_paid", o["total"]) - o.get("shipping_fee", 0.0)
    else:
        pool = o["total"] - o.get("delivery_fee", 0.0)
    pool = max(pool, 0.01)
    return [(pid, round(v / sub * pool, 2)) for pid, v in lines]


def build_events(pack, D, enquiries, labels):
    rng = random.Random(f"{SEED}-{pack}-events")
    ev = D["events"]
    orders = D["orders"]["orders"] if isinstance(D["orders"], dict) else D["orders"]
    days_in = {d["date"] for d in ev["site_daily"]}
    web = [o for o in orders if o["status"] != "payment_failed" and o.get("channel", "website") in ("website", "whatsapp_order")
           and o["placed_at"][:10] in days_in]
    by_day_orders = defaultdict(list)
    for o in web:
        by_day_orders[o["placed_at"][:10]].append(o)
    lab = {l["enquiryId"]: l for l in labels}
    sampled_enq = [e for e in enquiries if hfrac(pack, "enq", e["id"]) < SAMPLE]
    forced = {oid for e in sampled_enq for oid in lab[e["id"]]["linkedOrderIds"]}
    pdaily = defaultdict(dict)
    for r in ev["product_daily"]:
        pdaily[r["date"]][r["product_id"]] = r
    sessions = []   # (start, buyerId, [(offset_seconds, type, productId, value, extra)])

    def pick(day, key):
        rows = pdaily[day]
        ids = list(rows)
        w = [max(rows[i][key], 0.01) for i in ids]
        return rng.choices(ids, w)[0]

    used = defaultdict(lambda: {"views": 0, "atc": 0, "sessions": 0, "atc_sessions": 0})
    for e in sampled_enq:
        day = e["startedAt"][:10]
        first = e["messages"][0]
        at = datetime.fromisoformat(first["at"])
        pid = e["productIds"][0] if e["productIds"] else None
        vp = pid if pid in pdaily[day] else pick(day, "views")
        steps = [(-rng.randint(150, 420), "view", vp, 0, {}), (-rng.randint(40, 140), "click", vp, 0, {}),
                 (0, "ask", pid, 0, {"enquiryId": e["id"], "text": first["text"]})]
        sessions.append((at, e["customerId"], steps))
        used[day]["views"] += 1
        used[day]["sessions"] += 1
    for day, os_ in by_day_orders.items():
        for o in os_:
            if not (o["id"] in forced or hfrac(pack, "order", o["id"]) < SAMPLE):
                continue
            placed = datetime.fromisoformat(o["placed_at"])
            lines = order_lines(pack, o)
            steps, t = [], -rng.randint(240, 1500)
            for _ in range(rng.choice([0, 0, 1, 1, 2])):
                b = pick(day, "views") if day in pdaily else lines[0][0]
                steps.append((t, "view", b, 0, {}))
                t += rng.randint(20, 90)
                used[day]["views"] += 1
            for pid, _ in lines:
                steps += [(t, "view", pid, 0, {}), (t + rng.randint(5, 40), "click", pid, 0, {}), (t + rng.randint(45, 160), "add_to_cart", pid, 0, {})]
                t += rng.randint(170, 300)
                used[day]["views"] += 1
                used[day]["atc"] += 1
            for k, (pid, val) in enumerate(lines):
                steps.append((max(t, 0) + k, "buy", pid, val, {}))
            # buy at placed_at: shift so the last step lands on placed_at
            shift = -steps[-1][0]
            steps = [(s + shift, *rest) for s, *rest in steps]
            sessions.append((placed, o["customer_id"], steps))
            used[day]["sessions"] += 1
            used[day]["atc_sessions"] += 1
    # everyone else: browsing visitors, some leave items in the cart
    for d in ev["site_daily"]:
        day = d["date"]
        target_s = round(d["sessions"] * SAMPLE)
        target_v = round(d["product_page_views"] * SAMPLE)
        target_as = round(d["sessions_with_add_to_cart"] * SAMPLE)   # sessions that add something to the cart
        n = max(target_s - used[day]["sessions"], 0)
        if not n:
            continue
        views = [1] * n
        for _ in range(max(target_v - used[day]["views"] - n, 0)):
            views[rng.randrange(n)] += 1
        atc_sessions_left = max(target_as - used[day]["atc_sessions"], 0)
        plans = []
        for k in range(n):
            steps, t = [], 0
            for _ in range(views[k]):
                pid = pick(day, "views")
                steps.append((t, "view", pid, 0, {}))
                t += rng.randint(15, 90)
                if rng.random() < 0.45:
                    steps.append((t, "click", pid, 0, {}))
                    t += rng.randint(20, 120)
            plans.append(steps)
        # cart abandoners: sessions that clicked something, 1 (sometimes 2) items added, no purchase
        with_click = [k for k, st in enumerate(plans) if any(s[1] == "click" for s in st)]
        rng.shuffle(with_click)
        for k in with_click[:atc_sessions_left]:
            cl = [j for j, s in enumerate(plans[k]) if s[1] == "click"]
            for j in sorted(rng.sample(cl, min(len(cl), 2 if rng.random() < 0.25 else 1)), reverse=True):
                s = plans[k][j]
                plans[k].insert(j + 1, (s[0] + rng.randint(10, 60), "add_to_cart", s[2], 0, {}))
        base = datetime.fromisoformat(day + "T00:00:00+08:00")
        for k, st in enumerate(plans):
            start = base + timedelta(hours=rng.choices(range(24), HOUR_W)[0], minutes=rng.randrange(60), seconds=rng.randrange(60))
            st.sort(key=lambda s: s[0])
            sessions.append((start, f"v{day[5:7]}{day[8:10]}_{k + 1:04d}", st))
    # flatten: session ids in start order, event ids in time order
    sessions.sort(key=lambda s: (s[0] + timedelta(seconds=min(x[0] for x in s[2])), s[1]))
    rows = []
    for si, (anchor, buyer, steps) in enumerate(sessions, 1):
        for off, typ, pid, val, extra in steps:
            at = anchor + timedelta(seconds=off)
            r = {"sessionId": f"hs_{si:05d}", "personaId": "history", "experimentId": None, "arm": None, "type": typ,
                 "productId": pid, "value": val if typ == "buy" else 0, "at": at.isoformat(), "buyerId": buyer, "source": "history"}
            r.update(extra)
            rows.append(r)
    rows.sort(key=lambda r: (r["at"], r["sessionId"]))
    out = []
    for i, r in enumerate(rows, 1):
        out.append({"id": f"hev_{i:06d}", **r})
    return out


def build_personas(pack):
    p = os.path.join(ROOT, "_build", "seed", pack, "written", "personas.json")
    if not os.path.exists(p):
        return None, None
    w = json.load(open(p))
    return {"storeId": pack, "segments": w["segments"], "personas": w["personas"]}, {"storeId": pack, "buyers": w["heldout"]}


def build(pack):
    D = load(pack)
    rng = random.Random(f"{SEED}-{pack}-build")
    out = os.path.join(ROOT, "packs", pack, "seed")
    os.makedirs(out, exist_ok=True)
    enquiries, labels, stats = build_enquiries(pack, D, rng)
    events = build_events(pack, D, enquiries, labels)
    personas, heldout = build_personas(pack)
    dump(build_store(pack, D), os.path.join(out, "store.json"))
    dump({"products": build_products(pack, D)}, os.path.join(out, "products.json"))
    dump({"policies": build_policies(pack, D)}, os.path.join(out, "policies.json"))
    dump({"enquiries": enquiries}, os.path.join(out, "enquiries.json"))
    with open(os.path.join(out, "events.jsonl"), "w") as f:
        for e in events:
            f.write(json.dumps(e, ensure_ascii=False, separators=(",", ":")) + "\n")
    if personas:
        dump(personas, os.path.join(out, "personas.json"))
        dump(heldout, os.path.join(out, "heldout.json"))
    dump({"pack": pack, "note": "Answer key for the seed: each enquiry's true topic. Never load into the app or a prompt.",
          "labels": labels}, os.path.join(ROOT, "_truth", pack, "seed_labels.json"))
    c = Counter(e["type"] for e in events)
    print(json.dumps({"pack": pack, "enquiries": len(enquiries), "messages": sum(len(e["messages"]) for e in enquiries),
                      **stats, "topics": Counter(l["topic"] for l in labels), "events": len(events), "by_type": c,
                      "sessions": len({e["sessionId"] for e in events}), "personas": len(personas["personas"]) if personas else 0,
                      "heldout": len(heldout["buyers"]) if heldout else 0}, default=dict))


if __name__ == "__main__":
    stage = sys.argv[1] if len(sys.argv) > 1 else "plan"
    which = sys.argv[2] if len(sys.argv) > 2 else "all"
    packs = list(PACKS) if which == "all" else [which]
    for pk in packs:
        if stage == "plan":
            plan(pk)
        elif stage == "build":
            build(pk)
        else:
            raise SystemExit(f"unknown stage {stage}")
