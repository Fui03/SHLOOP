#!/usr/bin/env python3
"""Deterministic planner for the synthetic store-pack datasets (v2).

For each pack it builds:
  _build/<pack>/plan.json            one entry per chat thread: writer brief + hidden labels
  _build/<pack>/customers.json       customer pool (names, gender, area, language style)
  _build/<pack>/shopper_brief.json   non-leaky summary for the blinded persona writer
  packs/<pack>/orders.json           paid orders (plus failed payments), consistent with store rules
  packs/<pack>/events.json           daily funnel, derived from orders and chats
  _truth/<pack>/topic_spec.json, plan_stats.json, effects.json, resolution_matchers.json

Chat text is written later from plan.json (see data/README.md). Everything is seeded.

Usage:  python3 -I data/tools/build_plan.py
"""
import json, math, os, random
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # data/
TZ = "+08:00"
SEED = 20261203

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def load(pack, name):
    with open(os.path.join(ROOT, "packs", pack, name)) as f:
        return json.load(f)

def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False)
    os.replace(tmp, path)

def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S") + TZ

def parse(s):
    return datetime.fromisoformat(s[:19])

def D(s):
    return date.fromisoformat(s)

def daterange(a, b):
    d = a
    while d <= b:
        yield d
        d += timedelta(days=1)

def wchoice(rng, items):
    items = [(v, w) for v, w in items if w > 0]
    tot = sum(w for _, w in items)
    r = rng.random() * tot
    acc = 0
    for v, w in items:
        acc += w
        if r <= acc:
            return v
    return items[-1][0]

def in_range(d, a, b):
    return D(a) <= d <= D(b)

def at(d, h, m=0, s=0):
    return datetime.combine(d, time(0, 0)) + timedelta(hours=h, minutes=m, seconds=s)

def rand_time(rng, d, h1, h2):
    """uniform time on day d between hours h1 and h2 (floats)."""
    if h2 <= h1:
        h2 = h1 + 0.05
    mins = rng.uniform(h1 * 60, h2 * 60)
    t = datetime.combine(d, time(0, 0)) + timedelta(minutes=mins, seconds=rng.randint(0, 59))
    return min(t, at(d, 23, 59, 30))

# ---------------------------------------------------------------------------
# customers
# ---------------------------------------------------------------------------
NAMES = {
    "malay": {
        "f": ["Aisyah", "Nurul Ain", "Nur Izzah", "Siti Hajar", "Farah", "Amirah", "Hidayah", "Izzati", "Syafiqah", "Balqis", "Dayana",
              "Liyana", "Sofea", "Najwa", "Alya", "Insyirah", "Atikah", "Syazwani", "Wani", "Mira", "Zulaikha", "Qistina", "Nadia",
              "Shahirah", "Iman", "Fatin", "Aqilah", "Hafizah", "Azura", "Hani", "Raihana", "Athirah", "Husna", "Khadijah", "Nur Ain",
              "Syuhada", "Ain Nabila", "Siti Aishah", "Nurin", "Batrisyia"],
        "m": ["Ahmad", "Haziq", "Firdaus", "Hafiz", "Amir", "Danial", "Irfan", "Faiz", "Syahmi", "Aiman", "Khairul", "Shafiq", "Hakim",
              "Azlan", "Rizal", "Faizal", "Nabil", "Adib", "Kamal", "Hisham", "Luqman", "Imran", "Zikri", "Aqil", "Harith"],
        "father": ["Rahman", "Ismail", "Yusof", "Aziz", "Hamid", "Rashid", "Salleh", "Kamaruddin", "Osman", "Zainal", "Ibrahim", "Hassan",
                   "Abdullah", "Razak", "Jamaluddin", "Hashim", "Sulaiman", "Mustafa", "Halim", "Mohd Noor"],
    },
    "chinese": {
        "surname": ["Lim", "Tan", "Wong", "Chan", "Ng", "Teh", "Lee", "Ooi", "Yap", "Goh", "Chong", "Lau", "Khoo", "Cheah", "Leong", "Foo",
                    "Low", "Chew", "Lai", "Tay", "Koh", "Liew", "Soo", "Chin"],
        "f_cn": ["Wei Ling", "Mei Yee", "Jia Hui", "Pei Shan", "Xin Yi", "Hui Min", "Siew Ling", "Li Ying", "Yee Ling", "Shu Fen", "Zi Qi"],
        "m_cn": ["Chee Keong", "Kah Wai", "Jun Hao", "Wen Jie", "Wei Jie", "Kok Leong", "Boon Hock", "Zhi Hao", "Yong Sheng"],
        "f_en": ["Michelle", "Chloe", "Carmen", "Joanne", "Shirley", "Vivian", "Jasmine", "Yvonne", "Grace", "Sharon", "Melissa", "Winnie",
                 "Fiona", "Cheryl", "Stephanie", "Evelyn"],
        "m_en": ["Jason", "Kelvin", "Kenneth", "Ivan", "Daniel", "Eric", "Ben", "Ryan", "Bryan", "Alvin", "Desmond", "Calvin", "Marcus"],
    },
    "indian": {
        "f": ["Priya", "Kavitha", "Deepa", "Shalini", "Anusha", "Revathi", "Nisha", "Thivya", "Pavithra", "Saranya", "Malini",
              "Sangeetha", "Tharshini", "Yamini", "Kalaivani"],
        "m": ["Ravi", "Suresh", "Arjun", "Vinod", "Karthik", "Ganesh", "Prakash", "Dinesh", "Navin", "Hari", "Yugen", "Logesh", "Jeevan"],
        "father": ["Ramasamy", "Subramaniam", "Krishnan", "Muniandy", "Rajendran", "Selvam", "Kumar", "Nair", "Pillai", "Menon", "Naidu"],
    },
    "other": {
        "f": ["Rachel", "Joanna", "Kimberly", "Elena", "Sarah", "Felicia", "Jenny", "Clarice", "Hannah", "Melanie"],
        "m": ["Nick", "Adrian", "Tom", "Leon", "Patrick", "Gerald"],
        "last": ["D'Cruz", "Gomez", "Jaimin", "Fernandez", "Rozario", "Martin", "anak Jabu", "Gimbang", "Pereira", "Sipaun"],
    },
}
STYLE_BY_GROUP = {
    "malay": [("bm_casual", 0.36), ("bm_english_mix", 0.20), ("manglish", 0.24), ("english_casual", 0.14), ("english_formal", 0.06)],
    "chinese": [("manglish", 0.46), ("english_casual", 0.26), ("chinese_english_mix", 0.14), ("english_formal", 0.10), ("bm_english_mix", 0.04)],
    "indian": [("manglish", 0.45), ("english_casual", 0.30), ("english_formal", 0.12), ("bm_english_mix", 0.10), ("bm_casual", 0.03)],
    "other": [("english_casual", 0.45), ("english_formal", 0.20), ("manglish", 0.30), ("bm_english_mix", 0.05)],
}
STYLE_CLOTHING_MALAY = [("bm_casual", 0.45), ("bm_english_mix", 0.25), ("manglish", 0.12), ("english_casual", 0.13), ("english_formal", 0.05)]

def make_name(rng, group, gender):
    N = NAMES[group]
    if group == "malay":
        first = rng.choice(N["f"] if gender == "f" else N["m"])
        full = f"{first} {rng.choice(N['father'])}"
    elif group == "chinese":
        sur = rng.choice(N["surname"])
        if rng.random() < 0.55:
            first = rng.choice(N["f_en"] if gender == "f" else N["m_en"])
            full = f"{first} {sur}"
        else:
            first = rng.choice(N["f_cn"] if gender == "f" else N["m_cn"])
            full = f"{sur} {first}"
    elif group == "indian":
        first = rng.choice(N["f"] if gender == "f" else N["m"])
        full = f"{first} {rng.choice(N['father'])}"
    else:
        first = rng.choice(N["f"] if gender == "f" else N["m"])
        full = f"{first} {rng.choice(N['last'])}"
    return first, full

def display_name(rng, group, gender, first, full):
    style = wchoice(rng, [("first", 34), ("full", 28), ("lower", 10), ("emoji", 9), ("initial", 10), ("parent", 9)])
    last_word = full.split()[-1]
    if style == "first":
        return first
    if style == "full":
        return full
    if style == "lower":
        return (first.split()[0] + "." + last_word[0]).lower()
    if style == "emoji":
        return f"{first} {rng.choice(['🌸', '✨', '💕', '🌻', '🦋', '🍃', '☕', '🐱', '🌙'])}"
    if style == "initial":
        return f"{first} {last_word[0]}."
    if gender == "f":
        return {"malay": rng.choice(["Mama ", "Ummi ", "Mummy "]), "chinese": "Mummy ", "indian": "Amma ", "other": "Mum "}[group] + first.split()[0]
    return {"malay": rng.choice(["Abah ", "Papa "]), "chinese": "Daddy ", "indian": "Appa ", "other": "Dad "}[group] + first.split()[0]

def make_customers(rng, n, prefix, area_fn, group_shares, female_share, clothing=False):
    out = []
    used = set()
    for i in range(n):
        g = wchoice(rng, group_shares)
        gender = "f" if rng.random() < female_share else "m"
        for _ in range(30):
            first, full = make_name(rng, g, gender)
            if full not in used:
                break
        used.add(full)
        disp = display_name(rng, g, gender, first, full)
        handle = "@" + (first.split()[0] + rng.choice(["", ".", "_"]) + full.split()[-1]).lower().replace("'", "") + rng.choice(["", "", str(rng.randint(80, 99)), "_", "x", ".my"])
        style = wchoice(rng, STYLE_CLOTHING_MALAY if (clothing and g == "malay") else STYLE_BY_GROUP[g])
        out.append({"id": f"{prefix}{i+1:05d}", "display_name": disp, "full_name": full, "ig_handle": handle,
                    "group": g, "gender": gender, "style": style, "area": area_fn(rng)})
    return out

# ---------------------------------------------------------------------------
# writer hooks
# ---------------------------------------------------------------------------
WHO_FOR = {
    "f": ["my mum", "my husband", "my mother-in-law", "my boss", "the office team", "my daughter's class", "my best friend", "my grandma",
          "my sister", "my housemates", "a colleague who's leaving", "my neighbour", "my book club", "my son's tuition teacher", "my aunt",
          "my cousins", "the clinic staff", "my in-laws", "my dad", "my best friend's baby shower", "my church cell group", "my running group"],
    "m": ["my mum", "my wife", "my mother-in-law", "my boss", "the office team", "my son's class", "my best friend", "my grandma",
          "my sister", "my housemates", "a colleague who's leaving", "my neighbour", "my futsal kakis", "my aunt", "my girlfriend",
          "my cousins", "the workshop guys", "my in-laws", "my dad", "my team at work", "my badminton group"],
}
OCCASIONS = ["birthday", "farewell", "konvo celebration", "office hi-tea", "open house", "balik kampung visit", "school holiday gathering",
             "anniversary", "housewarming", "promotion celebration", "potluck", "retirement", "engagement", "thank-you gift", "get-well visit",
             "surprise for no reason", "team KPI celebration", "game night", "makan-makan with cousins", "Sunday family lunch",
             "first day at a new job", "baby's first birthday", "welcome-back party", "small kenduri at home", "movie night",
             "end-of-project celebration", "visiting a friend who just gave birth", "parents' 30th anniversary", "Deepavali visit to a friend"]
DETAILS = ["needs it by Saturday afternoon", "party starts at 7pm", "about {n} people coming", "it's a surprise, so delivery to the office",
           "budget is tight this month", "first time ordering", "ordered before and loved it", "saw a friend's Instagram story",
           "wants it to look nice for photos", "picking up on the way home from work", "the venue is a condo function room",
           "needs it before 3pm", "the birthday person is turning {age}", "elderly guests, so not too sweet",
           "kids are coming too", "has a 40-minute drive with it", "doesn't want anything too heavy after a big lunch"]
VERBS = ["change", "swap", "tukar", "replace", "switch", "mix and match", "choose my own", "customise", "instead of", "ganti", "pick", "can put"]

def make_hook(rng, gender, week):
    who = rng.choice(WHO_FOR[gender])
    occ = rng.choice([o for o in OCCASIONS if (o != "Deepavali visit to a friend" or week in (2, 3))])
    det = rng.choice(DETAILS).format(n=rng.choice([6, 8, 10, 12, 15, 20]), age=rng.choice([5, 7, 10, 16, 21, 30, 40, 60, 70]))
    return {"for": who, "occasion": occ, "detail": det}

TONES = ["polite", "casual", "chatty", "in a hurry", "slightly impatient", "unsure / indecisive", "friendly with emojis", "matter-of-fact", "excited", "very brief"]
OPENINGS = ["jumps straight into the question", "starts with 'Hi'", "starts with 'Hello'", "starts with 'Salam' or 'Assalamualaikum'",
            "starts with 'Hi sis' or 'Hi dear'", "starts with 'Hello boss' or 'Hi admin'", "starts with 'Good morning/afternoon/evening'",
            "starts with 'hihi' or 'hii'", "sends a few short bubbles in a row"]
TYPO = ["none", "light", "light", "heavy (shortforms, no punctuation)"]

def pick_opening(rng, cust):
    o = rng.choice(OPENINGS)
    while "Salam" in o and cust["group"] != "malay":
        o = rng.choice(OPENINGS)
    if cust["group"] == "malay" and cust["style"].startswith("bm") and rng.random() < 0.25:
        o = "starts with 'Salam' or 'Assalamualaikum'"
    return o

WEBSITE_FACTOR = {"website_chat_widget": 1.0, "website_whatsapp_button": 1.0, "instagram": 0.55, "whatsapp_direct": 0.6}
ORDERED = ("ordered", "ordered_with_swap", "ordered_default", "ordered_other")

def spread_over_week(rng, n, days, weight_fn):
    ws = [max(0.0, weight_fn(d)) for d in days]
    if sum(ws) == 0:
        ws = [1.0] * len(days)
    tot = sum(ws)
    raw = [n * w / tot for w in ws]
    alloc = [int(math.floor(x)) for x in raw]
    rem = n - sum(alloc)
    order = sorted([i for i in range(len(days)) if ws[i] > 0], key=lambda i: (raw[i] - alloc[i]) + rng.random() * 0.3, reverse=True)
    for i in order[:rem]:
        alloc[i] += 1
    out = []
    for d, k in zip(days, alloc):
        out += [d] * k
    return out

TIME_BANDS = [((8, 0), (11, 30), 0.12), ((11, 30), (14, 30), 0.30), ((14, 30), (19, 30), 0.18),
              ((19, 30), (23, 30), 0.35), ((23, 30), (23, 59), 0.05)]

def sample_time(rng, d):
    (h1, m1), (h2, m2), _ = wchoice(rng, [((a, b, w), w) for a, b, w in TIME_BANDS])
    return rand_time(rng, d, h1 + m1 / 60, h2 + m2 / 60)

# ===========================================================================
# CAKE
# ===========================================================================
CAKE_START, CAKE_END = date(2026, 10, 19), date(2026, 11, 29)
LAUNCH = date(2026, 11, 2)
FIRST_P08 = date(2026, 11, 4)

CAT = load("cake", "catalog.json")
POL = {p["id"]: p for p in load("cake", "policies.json")["policies"]}
PNAME = {p["id"]: p["name"] for p in CAT["products"]}
PRICE = {p["id"]: p["base_price"] for p in CAT["products"]}
SLUG = {p["id"]: p["slug"] for p in CAT["products"]}
FLAV = {f["id"]: f["name"] for f in CAT["flavours"]}
ALLERG = {p["id"]: set(p["attributes"].get("allergens", {}).get("contains", [])) for p in CAT["products"]}
NINE_IN = 60.0
SURCHARGE = {"mango_passion": 2.00, "yam_coconut": 1.50}
DEFAULT_BOX = ["chocolate_fudge", "burnt_cheesecake", "red_velvet", "pandan_gula_melaka", "matcha_azuki", "lotus_biscoff"]
ALLOWED_TO = DEFAULT_BOX + ["mango_passion", "yam_coconut"]
WHOLE = ["P03", "P04", "P05", "P06", "P07", "P08"]
ZA = POL["POL-DELIVERY-ZONES"]["facts"]["zone_a"]["areas"]
ZB = POL["POL-DELIVERY-ZONES"]["facts"]["zone_b"]["areas"]
ZOUT = POL["POL-DELIVERY-ZONES"]["facts"]["not_delivered_examples"]
ZONE_OF = {**{a: "A" for a in ZA}, **{b: "B" for b in ZB}}
HOME_AREAS = [("Petaling Jaya", 16), ("Damansara Utama", 3), ("Kelana Jaya", 3), ("Ara Damansara", 2), ("Bandar Utama", 3), ("TTDI", 2),
              ("Subang Jaya", 7), ("USJ", 4), ("Sunway", 3), ("Bangsar", 4), ("Mont Kiara", 3), ("Sri Hartamas", 2), ("Damansara Heights", 1),
              ("KL city centre", 4), ("Bangsar South", 2), ("Old Klang Road", 2), ("Cheras", 4), ("Kepong", 2), ("Setapak", 1), ("Sri Petaling", 2),
              ("Bukit Jalil", 2), ("Seri Kembangan", 1), ("Puchong", 4), ("Ampang", 2), ("Kota Damansara", 3), ("Sungai Buloh", 1),
              ("Shah Alam", 4), ("Setia Alam", 2), ("Kota Kemuning", 1), ("Klang town", 2)]
assert all(a in ZONE_OF for a, _ in HOME_AREAS)

def cake_week(d):
    return (d - CAKE_START).days // 7 + 1

def avail(pool, d):
    return [p for p in pool if p != "P08" or d >= LAUNCH]

def next_service_day(d):
    while d.weekday() == 0:
        d += timedelta(days=1)
    return d

def earliest_fulfil(placed, items):
    d = placed.date()
    if any(it["product_id"] in WHOLE for it in items):
        e = d + timedelta(days=2 if placed.hour < 14 else 3)
        if any(it["product_id"] == "P08" for it in items):
            e = max(e, FIRST_P08)
        return next_service_day(e)
    if placed.hour < 14 and d.weekday() != 0:
        return d
    return next_service_day(d + timedelta(days=1))

CAKE_TOPICS = {
    # id: (category, primary key, weekly counts W1..W6, base preventable probability)
    "swap_request":   ("option",      "option:slice_swap",           [74, 76, 66, 70, 64, 66], 0.92),
    "swap_durian":    ("option",      "blocked:durian",              [7, 7, 6, 7, 11, 13],     0.00),
    "swap_pistachio": ("option",      "approval:pistachio_slices",   [0, 0, 11, 13, 10, 8],    0.85),
    "halal":          ("policy",      "faq:halal",                   [15, 16, 17, 16, 15, 16], 0.75),
    "allergens":      ("info",        "info:allergens",              [10, 10, 32, 24, 17, 15], 0.70),
    "servings":       ("info",        "info:servings",               [15, 16, 15, 15, 14, 17], 0.88),
    "delivery_area":  ("policy",      "faq:delivery_zones",          [11, 11, 11, 12, 11, 11], 0.80),
    "same_day":       ("policy",      "faq:delivery_timing",         [15, 16, 16, 15, 14, 16], 0.75),
    "demand_gap":     ("demand_gap",  "demand_gap:*",                [10, 10, 10, 10, 13, 22], 0.00),
    "order_change":   ("policy_gap",  "policy_gap:order_changes",    [5, 6, 7, 12, 15, 11],    0.40),
    "bundle":         ("bundle",      "bundle:slice_box_drinks",     [3, 3, 4, 13, 8, 7],      0.65),
    "delivery_fee":   ("none",        "none:delivery_fee",           [3, 3, 3, 5, 11, 5],      0.00),
    "order_status":   ("none",        "none:order_status",           [13, 14, 15, 19, 15, 15], 0.00),
    "hours_pickup":   ("policy",      "faq:opening_hours_pickup",    [6, 7, 13, 6, 6, 8],      0.80),
    "payment":        ("policy",      "faq:payment",                 [4, 4, 3, 5, 4, 4],       0.80),
    "payment_issue":  ("none",        "none:payment_issue",          [1, 1, 1, 3, 2, 1],       0.00),
    "promo_glitch":   ("none",        "none:promo_glitch",           [0, 0, 0, 8, 3, 0],       0.00),
    "findability":    ("findability", "findability:*",               [6, 7, 7, 6, 5, 6],       0.80),
    "sold_out":       ("none",        "none:sold_out",               [0, 0, 8, 8, 5, 5],       0.00),
    "storage":        ("info",        "info:storage",                [3, 3, 4, 3, 3, 3],       0.70),
    "bulk_order":     ("none",        "none:bulk_quote",             [2, 3, 3, 4, 2, 5],       0.00),
    "misc":           ("none",        "none:misc",                   [4, 4, 4, 4, 4, 4],       0.00),
}

SOLD_OUT_DAYS = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08",
                 "2026-11-10", "2026-11-11", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-20", "2026-11-21", "2026-11-22",
                 "2026-11-27", "2026-11-28", "2026-11-29"]

def make_sold_out_schedule(rng):
    sched = {}
    for s in SOLD_OUT_DAYS:
        d = D(s)
        if d == LAUNCH:
            t = rand_time(rng, d, 21.0, 22.6)
        elif d.weekday() >= 5 or in_range(d, "2026-11-03", "2026-11-06"):
            t = rand_time(rng, d, 10.8, 13.9)
        else:
            t = rand_time(rng, d, 12.0, 16.5)
        sched[s] = t
    return sched

def cake_dayweight(topic, sched):
    def f(d):
        w = [0.65, 0.95, 1.0, 1.0, 1.1, 1.3, 1.25][d.weekday()]
        if in_range(d, "2026-11-09", "2026-11-11"): w *= 1.35
        if topic == "swap_pistachio":
            if d < LAUNCH: return 0
            if d == LAUNCH: w *= 0.6
            if in_range(d, "2026-11-13", "2026-11-15"): w *= 1.5
        if topic == "sold_out":
            return w if d.isoformat() in sched and sched[d.isoformat()].hour < 22 else 0
        if topic == "allergens":
            if in_range(d, "2026-11-02", "2026-11-05"): w *= 1.8
            if in_range(d, "2026-11-13", "2026-11-15"): w *= 1.4
        if topic == "hours_pickup":
            if in_range(d, "2026-11-03", "2026-11-07"): w *= 2.2
            if d >= date(2026, 11, 23): w *= 1.5
        if topic == "order_change" and in_range(d, "2026-11-12", "2026-11-20"): w *= 1.6
        if topic == "delivery_fee" and in_range(d, "2026-11-16", "2026-11-19"): w *= 2.6
        if topic == "bundle" and in_range(d, "2026-11-09", "2026-11-12"): w *= 1.6
        if topic == "swap_durian" and d >= date(2026, 11, 18): w *= 1.6
        if topic == "promo_glitch" and not in_range(d, "2026-11-09", "2026-11-15"): return 0
        if topic == "order_status":
            if d.weekday() == 0: return 0.25 * w
            if in_range(d, "2026-11-10", "2026-11-14"): w *= 1.5
        if topic == "bulk_order" and d >= date(2026, 11, 23): w *= 1.5
        return w
    return f

SWAP_VARIANTS = [
    ("choc_to_mango", [("chocolate_fudge", "mango_passion", 1)], 34),
    ("choc_to_burnt", [("chocolate_fudge", "burnt_cheesecake", 1)], 9),
    ("matcha_to_mango", [("matcha_azuki", "mango_passion", 1)], 8),
    ("matcha_to_burnt", [("matcha_azuki", "burnt_cheesecake", 1)], 4),
    ("matcha_to_lotus", [("matcha_azuki", "lotus_biscoff", 1)], 3),
    ("matcha_to_redvelvet", [("matcha_azuki", "red_velvet", 1)], 2),
    ("redvelvet_to_mango", [("red_velvet", "mango_passion", 1)], 5),
    ("choc_matcha_to_2mango", [("chocolate_fudge", "mango_passion", 1), ("matcha_azuki", "mango_passion", 1)], 6),
    ("all_burnt", [(f, "burnt_cheesecake", 1) for f in DEFAULT_BOX if f != "burnt_cheesecake"], 3),
    ("choc_to_yam", [("chocolate_fudge", "yam_coconut", 1)], 3),
    ("lotus_to_mango", [("lotus_biscoff", "mango_passion", 1)], 4),
    ("choc_to_redvelvet", [("chocolate_fudge", "red_velvet", 1)], 4),
    ("no_choc_any", [("chocolate_fudge", "*", 1)], 5),
    ("three_mango", [("chocolate_fudge", "mango_passion", 1), ("matcha_azuki", "mango_passion", 1), ("red_velvet", "mango_passion", 1)], 3),
    ("generic_choose", None, 7),
]
SWAP_REASONS = {
    "chocolate_fudge": ["{who} doesn't eat chocolate", "{who} is crazy about mango", "chocolate is too heavy for {who}", "{who} just had a chocolate cake last week",
                        "wants something fruity for {who}", "{who} gets migraines from chocolate", "{who} prefers cheesecake to chocolate"],
    "matcha_azuki": ["{who} finds matcha bitter", "nobody in the house likes matcha", "{who} says matcha tastes like grass", "{who} doesn't like red bean"],
    "red_velvet": ["{who} finds red velvet too sweet", "{who} doesn't like the cream cheese frosting", "{who} had red velvet at the last party"],
    "lotus_biscoff": ["{who} isn't a fan of biscoff", "wants more fruity flavours for {who}", "{who} finds biscoff too sweet"],
}

def resolve_swaps(rng, swaps):
    out = []
    for a, b, n in swaps:
        if b == "*":
            out.append({"from": a, "to": rng.choice(["burnt_cheesecake", "red_velvet", "mango_passion", "lotus_biscoff"]), "count": n, "to_requested": "any other flavour"})
        else:
            out.append({"from": a, "to": b, "count": n})
    return out

def describe_swaps(sw):
    parts = []
    for s in sw:
        if s.get("to_requested"):
            parts.append(f"{FLAV[s['from']]} → anything else (settles on {FLAV[s['to']]})")
        else:
            parts.append(f"{FLAV[s['from']]} → {FLAV[s['to']]}")
    return ", ".join(parts)

def cake_sub(rng, topic, d, cust, hook):
    w = cake_week(d)
    who = hook["for"]
    ex = {}
    if topic == "swap_request":
        key, raw, _ = wchoice(rng, [(v, v[2]) for v in SWAP_VARIANTS])
        if key == "generic_choose":
            a = rng.choice(["chocolate_fudge", "matcha_azuki", "red_velvet", "lotus_biscoff"])
            b = rng.choice([f for f in ALLOWED_TO if f != a])
            sw = [{"from": a, "to": b, "count": 1}]
            brief = (f"Asks whether they can choose their own flavours in the Signature Slice Box (no specific swap at first). "
                     f"After staff explain, settles on {FLAV[a]} → {FLAV[b]}.")
        else:
            sw = resolve_swaps(rng, raw)
            if key == "all_burnt":
                brief = "Wants all six slices in the Signature Slice Box to be Burnt Basque Cheesecake (the family only eats cheesecake)."
            elif key == "three_mango":
                brief = "Wants half the box to be Mango Passion Cheesecake: Chocolate Fudge, Matcha Azuki and Red Velvet each swapped for mango."
            else:
                reason = rng.choice(SWAP_REASONS[raw[0][0]]).format(who=who)
                brief = f"Wants the Signature Slice Box with {describe_swaps(sw)} (reason to paraphrase: {reason})."
        ex["swaps"] = sw
        ex["verb_hint"] = rng.choice(VERBS)
        return key, ["P01"], brief, ex
    if topic == "swap_durian":
        v = wchoice(rng, [("choc_to_durian", 50), ("add_durian_slice", 25), ("all_durian_box", 15), ("durian_any_slice", 10)])
        txt = {"choc_to_durian": "Wants to swap the Chocolate Fudge slice in the Signature Slice Box for durian.",
               "add_durian_slice": "Asks if one slice in the box can be Musang King durian.",
               "all_durian_box": "Asks for a full box of six durian slices for a durian-loving family member.",
               "durian_any_slice": "Asks whether durian is one of the slice flavours they can pick."}[v]
        if w >= 5:
            txt += " Mentions that durian season is all over social media now."
        ex["swaps"] = [{"from": "all" if v == "all_durian_box" else "chocolate_fudge", "to": "durian_musang_king", "count": 6 if v == "all_durian_box" else 1}]
        return v, ["P01"], txt, ex
    if topic == "swap_pistachio":
        v = wchoice(rng, [("box_pistachio_slice", 55), ("single_pistachio_slice", 30), ("half_box_pistachio", 15)])
        frm = rng.choice(["chocolate_fudge", "matcha_azuki", "red_velvet"])
        txt = {"box_pistachio_slice": f"Saw the new Pistachio Kunafa Cake; wants one pistachio slice in the Signature Slice Box instead of {FLAV[frm]}.",
               "single_pistachio_slice": "Wants to buy Pistachio Kunafa by the slice, to try it before committing to a whole cake.",
               "half_box_pistachio": "Wants three pistachio kunafa slices in the Signature Slice Box."}[v]
        if v != "single_pistachio_slice":
            ex["swaps"] = [{"from": frm, "to": "pistachio_kunafa", "count": 3 if v == "half_box_pistachio" else 1}]
        return v, (["P01", "P08"] if v != "single_pistachio_slice" else ["P02", "P08"]), txt, ex
    if topic == "halal":
        v = wchoice(rng, [("is_it_halal", 40), ("has_certificate", 20), ("office_muslim_colleagues", 15), ("gelatin", 10), ("alcohol_rum", 10), ("which_products", 5)])
        if cust["group"] != "malay" and v in ("is_it_halal", "has_certificate", "which_products"):
            v = "office_muslim_colleagues"
        prod = {"gelatin": "P07", "alcohol_rum": rng.choice(["P10", "P06"])}.get(v) or rng.choice(avail(["P01", "P01", "P03", "P08", "P10", "P06", "P09"], d) + [None])
        txt = {"is_it_halal": "Asks if the cakes are halal before ordering.",
               "has_certificate": "Asks whether the bakery has a halal certificate or halal logo.",
               "office_muslim_colleagues": f"Ordering for {rng.choice(['Muslim colleagues', 'Muslim guests', 'a Muslim friend', 'an office event with Muslim staff'])}; needs to know the halal status before buying.",
               "gelatin": "Asks whether any gelatin is used in the Mango Passion Cheesecake (and what kind).",
               "alcohol_rum": f"Asks whether there is rum or any alcohol in the {PNAME.get(prod, 'cakes')}.",
               "which_products": "Asks which of the products are halal."}[v]
        if v in ("gelatin", "alcohol_rum") and rng.random() < 0.5:
            txt += " Also asks about halal status in general."
        ex["staff_variant"] = "loose" if rng.random() < 0.15 else "correct"
        return v, ([prod] if prod else []), txt, ex
    if topic == "allergens":
        if w >= 3 and rng.random() < 0.7:
            v = wchoice(rng, [("pistachio_peanut", 25), ("pistachio_nut_trace", 20), ("which_no_nuts_kid", 30), ("slice_box_nuts", 25)])
        else:
            v = wchoice(rng, [("which_no_nuts_kid", 22), ("slice_box_nuts", 16), ("egg_allergy", 14), ("lactose", 14), ("gluten_free", 10), ("coconut_allergy", 12), ("sesame_soy", 12)])
        age = rng.choice([3, 4, 5, 6, 7, 8, 9])
        txt = {"pistachio_peanut": f"{who[0].upper() + who[1:]} has a peanut allergy; asks if the Pistachio Kunafa Cake has peanuts or is safe.",
               "pistachio_nut_trace": "Wants the pistachio cake for a party, but one guest has a tree-nut allergy; asks which other cakes are OK and about cross-contamination.",
               "which_no_nuts_kid": f"Organising a party for a {age}-year-old; one child has a nut allergy; asks which cakes contain nuts.",
               "slice_box_nuts": "Asks whether the Signature Slice Box has any nuts in it.",
               "egg_allergy": "Asks which cakes have no egg (a family member is allergic to egg).",
               "lactose": "Lactose intolerant; asks which items have no milk.",
               "gluten_free": "Asks if any cake is gluten-free.",
               "coconut_allergy": "Allergic to coconut; asks which cakes are safe (worried about the pandan gula melaka and the slice box).",
               "sesame_soy": rng.choice(["Asks whether sesame is used anywhere.", "Asks which cakes contain soy."])}[v]
        prod = {"pistachio_peanut": ["P08"], "pistachio_nut_trace": ["P08"], "slice_box_nuts": ["P01"], "coconut_allergy": ["P05", "P01"]}.get(v, [])
        if v == "which_no_nuts_kid" and w >= 3 and rng.random() < 0.5:
            txt += " Has seen the new pistachio cake and is worried about it."
        return v, prod, txt, ex
    if topic == "servings":
        v = wchoice(rng, [("7in_pax", 40), ("office_n_people", 25), ("9in_vs_two_7in", 10), ("slice_size", 15), ("dimensions_weight", 10)])
        pool = avail(["P03", "P03", "P04", "P05", "P06", "P07", "P08"], d)
        if v in ("9in_vs_two_7in", "office_n_people"):
            pool = ["P03", "P03", "P04", "P05", "P06", "P07"]
        prod = rng.choice(pool) if v != "slice_size" else "P01"
        txt = {"7in_pax": f"Asks how many people a 7-inch {PNAME[prod]} can feed.",
               "9in_vs_two_7in": f"Asks whether one 9-inch or two 7-inch {PNAME[prod]} is better for a party of about {rng.choice([15, 16, 18, 20])}.",
               "slice_size": "Asks how big each slice in the Signature Slice Box is and whether one box is enough for a small group.",
               "dimensions_weight": f"Asks the exact diameter, height or weight of the {PNAME[prod]} (to fit a cake stand or a cake box)."}.get(v)
        if v == "office_n_people":
            n = rng.choice([6, 8, 10, 12, 14, 15, 18, 20, 25])
            ex["party_size"] = n
            txt = f"Needs cake for about {n} people; asks which size of {PNAME[prod]} is enough."
        return v, [prod], txt, ex
    if topic == "delivery_area":
        if rng.random() < 0.7:
            area = rng.choice(ZOUT)
            v = "out_of_zone"
            txt = f"Lives in {area}; asks if Kek Kita can deliver there and how much."
        else:
            area = rng.choice(["Puchong", "Shah Alam", "Cheras", "Kota Damansara", "Setia Alam", "Klang town", "Bukit Jalil", "Sunway", "Ara Damansara", "Ampang", "Seri Kembangan", "Kepong"])
            v = "in_zone_check"
            txt = f"Asks if Kek Kita delivers to {area} and the delivery fee."
        ex["area"] = area
        ex["zone"] = ZONE_OF.get(area, "out")
        prod = rng.choice(avail(["P01", "P03", "P08", "P10"], d) + [None])
        return v, ([prod] if prod else []), txt, ex
    if topic == "same_day":
        v = wchoice(rng, [("today_delivery", 35), ("whole_cake_tomorrow", 25), ("monday_delivery", 10), ("time_slot", 15), ("urgent_2_hours", 15)])
        if v in ("today_delivery", "urgent_2_hours"):
            prod = wchoice(rng, [("P01", 60), ("P09", 20), ("P10", 10), ("P02", 10)])
        elif v == "whole_cake_tomorrow":
            prod = rng.choice(avail(WHOLE, d))
        else:
            prod = rng.choice(avail(["P01", "P03", "P04", "P06", "P07", "P09", "P10"], d))
        txt = {"today_delivery": f"Wants a {PNAME[prod]} delivered today; asks if it's still possible.",
               "whole_cake_tomorrow": f"Wants a {PNAME[prod]} for tomorrow.",
               "monday_delivery": f"Wants a {PNAME[prod]} delivered or picked up on a Monday.",
               "time_slot": f"Asks which delivery time slots there are for the {PNAME[prod]} and whether they can choose an exact time.",
               "urgent_2_hours": f"Needs a {PNAME[prod]} within the next 2 hours for a surprise."}[v]
        return v, [prod], txt, ex
    if topic == "demand_gap":
        opts = [("durian", 2 if w < 5 else 5), ("eggless_vegetarian", 3), ("less_sweet_sugar_free", 2), ("custom_design", 2), ("gluten_free", 1 if w >= 3 else 0)]
        if w == 6:
            opts.append(("log_cake_christmas", 8))
        v = wchoice(rng, opts)
        txt = {"durian": "Asks if they sell a whole durian cake." + (" Says durian season is everywhere now." if w >= 5 else ""),
               "eggless_vegetarian": "Vegetarian who doesn't eat egg; asks if there is any eggless cake.",
               "less_sweet_sugar_free": f"Asks for a sugar-free, keto or diabetic-friendly cake for {who}.",
               "custom_design": rng.choice(["Wants a custom character cake (cartoon theme) for a child's birthday.", "Wants a photo printed on the cake.", "Wants a two-tier custom fondant cake for an engagement."]),
               "gluten_free": "Asks for a gluten-free cake for a friend with coeliac disease.",
               "log_cake_christmas": "Asks whether they have a Christmas log cake for the Christmas pre-order."}[v]
        ex["demand_item"] = v
        return v, [], txt, ex
    if topic == "order_change":
        v = wchoice(rng, [("change_date", 30), ("change_flavour_after_paid", 20), ("cancel_refund", 25), ("wrong_address", 10), ("double_order", 10), ("add_swap_after_order", 5)])
        txt = {"change_date": "Already paid; wants to move the delivery date.",
               "change_flavour_after_paid": "Already paid for a slice box; wants to change some flavours.",
               "cancel_refund": "Already paid; plans changed, wants to cancel and get a refund.",
               "wrong_address": "Already paid; typed the wrong delivery address.",
               "double_order": "Accidentally paid for the same order twice; wants one cancelled and refunded.",
               "add_swap_after_order": "Already paid for a slice box; now wants to swap a flavour."}[v]
        if v in ("cancel_refund", "double_order"):
            sv = wchoice(rng, [("A_allow_if_2_days", 25), ("B_no_cancel_after_payment", 25), ("C_refund_ok", 30), ("D_check_with_boss", 20)])
        elif v == "wrong_address":
            sv = wchoice(rng, [("A_allow_if_2_days", 50), ("D_check_with_boss", 50)])
        else:
            sv = wchoice(rng, [("A_allow_if_2_days", 45), ("B_no_cancel_after_payment", 30), ("D_check_with_boss", 25)])
        ex["staff_variant"] = sv
        return v, [], txt, ex
    if topic == "bundle":
        v = wchoice(rng, [("box_plus_drinks_discount", 45), ("any_combo_set", 30), ("1111_combo", 15 if w == 4 else 0), ("two_boxes_discount", 10)])
        txt = {"box_plus_drinks_discount": "Wants a Signature Slice Box plus 2 bottled drinks; asks if there's a cheaper combo price.",
               "any_combo_set": "Asks if there are any sets or combos (cake + drinks) for a small gathering.",
               "1111_combo": "Asks if there's any 11.11 combo deal besides the free delivery.",
               "two_boxes_discount": "Buying two slice boxes; asks for a discount or set price."}[v]
        return v, (["P01", "P11"] if v != "two_boxes_discount" else ["P01"]), txt, ex
    if topic == "delivery_fee":
        opts = [("zone_b_expensive", 35), ("waive_fee", 25), ("free_threshold_zone_b", 15)]
        if d >= date(2026, 11, 16):
            opts.append(("promo_ended", 45))
        v = wchoice(rng, opts)
        txt = {"zone_b_expensive": "Complains that RM18 delivery to their area is expensive.",
               "promo_ended": "Got free delivery during 11.11; annoyed that it's RM10 again for a small order.",
               "waive_fee": "Asks staff to waive the delivery fee as a regular customer.",
               "free_threshold_zone_b": "Asks why free delivery over RM150 is only for Zone A."}[v]
        if v in ("zone_b_expensive", "free_threshold_zone_b"):
            ex["area"] = rng.choice(["Puchong", "Shah Alam", "Cheras", "Setia Alam", "Klang town", "Kepong", "Ampang", "Bukit Jalil"])
        else:
            ex["area"] = rng.choice(["Petaling Jaya", "Subang Jaya", "USJ", "Kelana Jaya", "Bangsar", "TTDI", "Sunway"])
        ex["zone"] = ZONE_OF[ex["area"]]
        return v, [], txt, ex
    if topic == "order_status":
        if d.weekday() == 0:
            v = "no_confirmation"
        else:
            v = wchoice(rng, [("where_is_my_order", 40), ("rider_late", 20), ("no_confirmation", 12), ("damaged_on_arrival", 10), ("wrong_item", 6), ("pickup_ready", 12)])
        txt = {"where_is_my_order": "Asks for the status of today's delivery.",
               "rider_late": "The delivery slot has ended and the cake hasn't arrived; the party is starting.",
               "no_confirmation": "Paid but didn't receive an order confirmation.",
               "damaged_on_arrival": "The cake arrived with smudged cream or a collapsed side; sends a photo.",
               "wrong_item": "Received the wrong flavour.",
               "pickup_ready": "Asks if their pickup order is ready."}[v]
        return v, [], txt, ex
    if topic == "hours_pickup":
        if w == 3 and rng.random() < 0.6 and d <= date(2026, 11, 8):
            v, txt = "deepavali_open", "Asks whether the shop is open on Deepavali (Sunday 8 Nov) and the Monday after."
        elif w == 6 and rng.random() < 0.5:
            v, txt = "christmas_dates", "Asks about Christmas week opening days and the last delivery date before Christmas."
        else:
            v = wchoice(rng, [("open_monday", 30), ("pickup_hours", 35), ("shop_location_parking", 25), ("dine_in", 10)])
            txt = {"open_monday": "Asks if the shop is open on Monday.", "pickup_hours": "Asks what time they can pick up.",
                   "shop_location_parking": "Asks for the exact pickup location and where to park.", "dine_in": "Asks if they can eat at the shop."}[v]
        return v, [], txt, ex
    if topic == "payment":
        v = wchoice(rng, [("tng_ok", 30), ("cod", 22), ("bank_in_transfer", 22), ("pay_later", 10), ("card_ok", 16)])
        txt = {"tng_ok": "Asks if they can pay with Touch 'n Go eWallet.", "cod": "Asks if cash on delivery is possible.",
               "bank_in_transfer": "Asks if they can bank in (manual transfer) instead of paying on the website.",
               "pay_later": "Asks if they can pay later or in instalments (buy now pay later).", "card_ok": "Asks if they can pay by credit card."}[v]
        return v, [], txt, ex
    if topic == "payment_issue":
        return "fpx_failed", [], "Tried to pay by FPX; money was deducted from the bank but the website shows the payment failed. Worried.", ex
    if topic == "promo_glitch":
        v = wchoice(rng, [("free_delivery_not_applied", 70), ("total_just_below_111", 30)])
        txt = {"free_delivery_not_applied": "During 11.11, the free Zone A delivery for RM111+ didn't apply at checkout although the cart was above RM111.",
               "total_just_below_111": "Cart is about RM100 and wants free delivery anyway because it's 11.11."}[v]
        ex["area"] = rng.choice(["Petaling Jaya", "Subang Jaya", "USJ", "Bangsar", "Mont Kiara"])
        ex["zone"] = "A"
        return v, [], txt, ex
    if topic == "findability":
        v = wchoice(rng, [("single_slice", 45), ("message_plaque", 45), ("party_pack", 10)])
        txt = {"single_slice": "Asks if they sell cake by the slice (doesn't want a whole box).",
               "message_plaque": "Asks if they can write a name or a message on a whole cake.",
               "party_pack": "Asks if candles, a knife and plates come with the cake."}[v]
        ex["findability_item"] = v
        return v, {"single_slice": ["P02"], "message_plaque": ["P13"], "party_pack": ["P14"]}[v], txt, ex
    if topic == "sold_out":
        v = wchoice(rng, [("sold_out_today", 45), ("reserve_date", 30), ("why_limited", 25)])
        txt = {"sold_out_today": "The Pistachio Kunafa Cake shows sold out today; asks if any are left.",
               "reserve_date": "Pistachio is sold out today; asks to reserve one for a specific date.",
               "why_limited": "Pistachio is sold out again; asks why it's limited and when it's easier to get."}[v]
        return v, ["P08"], txt, ex
    if topic == "storage":
        v = wchoice(rng, [("how_long_keep", 35), ("car_journey", 25), ("freeze", 20), ("kek_lapis_shelf", 20)])
        txt = {"how_long_keep": "Asks how long the cake can be kept.", "car_journey": "Driving 1.5 hours to their hometown; asks if the cake will survive outside the fridge.",
               "freeze": "Asks if they can freeze leftover cake.", "kek_lapis_shelf": "Asks how long the kek lapis lasts and whether it needs the fridge."}[v]
        return v, (["P10"] if v == "kek_lapis_shelf" else []), txt, ex
    if topic == "bulk_order":
        v = wchoice(rng, [("office_boxes", 50), ("event_cupcakes", 25), ("corporate_invoice", 25)])
        n = rng.choice([10, 12, 15, 20])
        txt = {"office_boxes": f"Wants {n} Signature Slice Boxes for an office event; asks about lead time and a discount.",
               "event_cupcakes": f"Needs {n} cupcake boxes for an event.",
               "corporate_invoice": f"Corporate gift order of {n} slice boxes; needs an invoice or quotation with the company name, and asks about e-invoice."}[v]
        ex["quantity"] = n
        return v, (["P09"] if v == "event_cupcakes" else ["P01"]), txt, ex
    v = wchoice(rng, [("compliment", 35), ("supplier_pitch", 20), ("job_enquiry", 15), ("wrong_number", 10), ("hello_only", 20)])
    txt = {"compliment": "Says the cake they had last weekend was amazing (thank-you message).",
           "supplier_pitch": "A packaging or marketing supplier pitching their service.",
           "job_enquiry": "Asks if the bakery is hiring part-time staff.", "wrong_number": "Messaged the wrong number (looking for someone else).",
           "hello_only": "Says hi and asks a vague question, then disappears after the staff reply."}[v]
    return v, [], txt, ex

def cake_outcome(rng, topic, sub, ex, start, first_reply):
    if topic == "swap_request":
        return wchoice(rng, [(("ordered_with_swap", "staff_manual_swap"), 45), (("ordered_default", "gave_up_on_swap"), 12),
                             (("no_order", "swap_process_troublesome"), 33), (("undecided", "will_think"), 10)])
    if topic == "swap_durian":
        return wchoice(rng, [(("ordered_default", "durian_unavailable"), 20), (("ordered_with_swap", "picked_mango_instead"), 15),
                             (("no_order", "durian_unavailable"), 65)])
    if topic == "swap_pistachio":
        return wchoice(rng, [(("ordered_default", "pistachio_not_in_box"), 25), (("ordered_other", "bought_whole_pistachio"), 15),
                             (("no_order", "pistachio_not_by_slice"), 60)])
    if topic == "halal":
        if sub == "has_certificate":
            return wchoice(rng, [(("no_order", "needs_certification"), 55), (("ordered", "ok_without_cert"), 30), (("undecided", "will_check"), 15)])
        return wchoice(rng, [(("ordered", "reassured"), 55), (("no_order", "needs_certification"), 20), (("undecided", "will_check"), 25)])
    if topic == "allergens":
        if sub in ("egg_allergy", "lactose", "gluten_free"):
            return wchoice(rng, [(("no_order", "no_suitable_product"), 80), (("undecided", "will_check"), 20)])
        if sub == "pistachio_peanut":
            return wchoice(rng, [(("ordered", "no_peanuts_ok"), 55), (("no_order", "allergy_risk"), 25), (("undecided", "will_check"), 20)])
        return wchoice(rng, [(("ordered", "found_safe_option"), 50), (("no_order", "allergy_risk"), 30), (("undecided", "will_check"), 20)])
    if topic == "servings":
        return wchoice(rng, [(("ordered", "size_clear"), 62), (("undecided", "will_think"), 25), (("no_order", "too_small_or_pricey"), 13)])
    if topic == "delivery_area":
        if sub == "out_of_zone":
            return wchoice(rng, [(("no_order", "out_of_zone"), 70), (("ordered", "self_pickup_or_own_courier"), 22), (("undecided", "will_check"), 8)])
        return wchoice(rng, [(("ordered", "in_zone"), 70), (("undecided", "will_think"), 30)])
    if topic == "same_day":
        ok_today = first_reply.date() == start.date() and first_reply.hour < 13 and start.weekday() != 0
        if sub in ("today_delivery", "urgent_2_hours"):
            if sub == "today_delivery" and ok_today:
                return wchoice(rng, [(("ordered", "timing_ok"), 70), (("undecided", "will_think"), 30)])
            return wchoice(rng, [(("ordered_other", "later_date"), 35), (("no_order", "missed_cutoff"), 65)])
        if sub in ("whole_cake_tomorrow", "monday_delivery"):
            return wchoice(rng, [(("ordered_other", "later_date_or_same_day_item"), 40), (("no_order", "lead_time"), 50), (("undecided", "will_think"), 10)])
        return wchoice(rng, [(("ordered", "timing_ok"), 65), (("undecided", "will_think"), 35)])
    if topic == "demand_gap":
        return wchoice(rng, [(("no_order", "not_sold"), 80), (("ordered_other", "bought_something_else"), 20)])
    if topic in ("order_change", "order_status", "payment_issue"):
        return ("post_purchase", sub)
    if topic == "delivery_fee":
        if sub == "promo_ended":
            return wchoice(rng, [(("post_purchase", "complained_after_paying"), 40), (("ordered", "accepted_fee"), 25), (("no_order", "fee_too_high"), 35)])
        return wchoice(rng, [(("ordered", "accepted_fee"), 45), (("no_order", "fee_too_high"), 55)])
    if topic == "promo_glitch":
        if sub == "free_delivery_not_applied":
            return wchoice(rng, [(("ordered", "staff_fixed_manually"), 60), (("no_order", "gave_up"), 40)])
        return wchoice(rng, [(("ordered", "added_item_to_reach_111"), 50), (("no_order", "fee_too_high"), 50)])
    if topic == "bundle":
        return wchoice(rng, [(("ordered", "bought_items_separately"), 55), (("no_order", "no_combo"), 25), (("undecided", "will_think"), 20)])
    if topic == "hours_pickup":
        return wchoice(rng, [(("ordered", "info_ok"), 45), (("n_a", "info_only"), 55)])
    if topic == "payment":
        if sub in ("cod", "bank_in_transfer", "pay_later"):
            return wchoice(rng, [(("ordered", "paid_online_instead"), 50), (("no_order", "wanted_other_payment"), 35), (("undecided", "will_think"), 15)])
        return wchoice(rng, [(("ordered", "payment_ok"), 70), (("undecided", "will_think"), 30)])
    if topic == "findability":
        return wchoice(rng, [(("ordered", "found_item"), 70), (("undecided", "will_think"), 30)])
    if topic == "sold_out":
        return wchoice(rng, [(("ordered_other", "booked_another_day"), 45), (("no_order", "sold_out"), 55)])
    if topic == "storage":
        return wchoice(rng, [(("ordered", "info_ok"), 40), (("n_a", "info_only"), 60)])
    if topic == "bulk_order":
        return wchoice(rng, [(("ordered", "bulk_confirmed"), 40), (("undecided", "awaiting_quote"), 60)])
    return ("n_a", sub)

IF_FIXED = {
    ("swap_request", "no_order"): (0.75, "ordered_with_swap", "self_served_swap"),
    ("swap_request", "ordered_default"): (0.85, "ordered_with_swap", "self_served_swap"),
    ("swap_request", "undecided"): (0.5, "ordered_with_swap", "self_served_swap"),
    ("swap_pistachio", "no_order"): (0.5, "ordered_with_swap", "pistachio_slice_if_approved"),
    ("swap_pistachio", "ordered_default"): (0.8, "ordered_with_swap", "pistachio_slice_if_approved"),
    ("servings", "undecided"): (0.5, "ordered", "size_clear_on_page"),
    ("servings", "no_order"): (0.2, "ordered", "size_clear_on_page"),
    ("allergens", "undecided"): (0.4, "ordered", "allergens_on_page"),
    ("halal", "undecided"): (0.3, "ordered", "halal_status_on_page"),
    ("delivery_area", "undecided"): (0.3, "ordered", "zone_on_page"),
    ("findability", "undecided"): (0.5, "ordered", "found_on_page"),
    ("bundle", "no_order"): (0.5, "ordered", "bundle_available"),
    ("bundle", "undecided"): (0.5, "ordered", "bundle_available"),
}

def if_fixed(rng, table, topic, outcome):
    rule = table.get((topic, outcome))
    x = rng.random()
    if rule and x < rule[0]:
        return {"outcome": rule[1], "reason": rule[2]}
    return None

STAFF_FOR_DAY = {0: "lina", 1: "aina", 2: "aina", 3: "aina", 4: "aina", 5: "jess", 6: "jess"}

def cake_staff_delay(rng, start, week):
    d = start.date()
    dow = d.weekday()
    open_h, close_h = (11, 17) if dow == 0 else (10, 21)
    t = start.hour + start.minute / 60
    def next_open(day):
        o = 11 if day.weekday() == 0 else 10
        return at(day, o) + timedelta(minutes=rng.randint(2, 50))
    if open_h <= t < close_h:
        med = 5.0
        if dow >= 5: med *= 1.5
        if dow == 0: med *= 4
        if in_range(d, "2026-11-09", "2026-11-12"): med *= 4
        elif week == 4: med *= 2
        if in_range(d, "2026-11-02", "2026-11-04"): med *= 1.8
        mins = max(0.5, rng.lognormvariate(math.log(med), 0.85))
        reply = start + timedelta(minutes=mins)
        if reply.date() != d or reply.hour + reply.minute / 60 >= close_h:
            nd = d + timedelta(days=1)
            return STAFF_FOR_DAY[nd.weekday()], next_open(nd), True, "next_morning"
        staff = STAFF_FOR_DAY[dow]
        if 1 <= dow <= 4 and reply.hour >= 18:
            staff = "lina"
        return staff, reply, False, ("quick" if mins < 15 else ("slow" if mins < 120 else "very_slow"))
    if close_h <= t < 23.5 and dow != 0 and rng.random() < 0.18:
        mins = rng.uniform(6, 40)
        return "lina", start + timedelta(minutes=mins), False, ("quick" if mins < 15 else "slow")
    nd = d if t < open_h else d + timedelta(days=1)
    return STAFF_FOR_DAY[nd.weekday()], next_open(nd), True, "next_morning"

def order_status_time(rng, d, sub):
    if sub == "rider_late":
        return rand_time(rng, d, 14.2, 20.6)
    if sub == "where_is_my_order":
        return rand_time(rng, d, 11.2, 19.8)
    if sub == "pickup_ready":
        return rand_time(rng, d, 10.2, 18.8)
    if sub in ("damaged_on_arrival", "wrong_item"):
        return rand_time(rng, d, 12.5, 21.5)
    return sample_time(rng, d)

def plan_cake(rng, sched):
    customers = make_customers(rng, 4200, "KKC", lambda r: wchoice(r, HOME_AREAS),
                               [("malay", 0.47), ("chinese", 0.33), ("indian", 0.14), ("other", 0.06)], 0.66)
    slots = []
    for wk in range(6):
        days = [CAKE_START + timedelta(days=wk * 7 + i) for i in range(7)]
        for topic, (cat, key, counts, prev) in CAKE_TOPICS.items():
            for d in spread_over_week(rng, counts[wk], days, cake_dayweight(topic, sched)):
                slots.append((topic, d))
    slots.sort(key=lambda x: (x[1], x[0]))
    rng.shuffle(slots)
    plan = []
    last_seen = {}
    fresh_iter = iter(customers)
    reuse_pool = []
    malay_pool = [c for c in customers if c["group"] == "malay"]
    def fresh():
        while True:
            c = next(fresh_iter)
            if c["id"] not in last_seen:
                return c
    for topic, d in slots:
        cat, key, counts, prev = CAKE_TOPICS[topic]
        week = cake_week(d)
        if topic == "halal" and rng.random() < 0.75:
            c = rng.choice(malay_pool)
        elif topic == "delivery_area":
            c = fresh()
        elif reuse_pool and rng.random() < (0.45 if topic in ("order_status", "order_change", "delivery_fee") else 0.25):
            c = rng.choice(reuse_pool)
        else:
            c = fresh()
        hook = make_hook(rng, c["gender"], week)
        sub, products, brief, ex = cake_sub(rng, topic, d, c, hook)
        if topic == "order_status":
            start = order_status_time(rng, d, sub)
        elif topic == "sold_out":
            so = sched[d.isoformat()]
            h0 = so.hour + so.minute / 60 + 0.1
            start = rand_time(rng, d, h0, min(23.8, h0 + 6))
        elif topic == "swap_pistachio" and d == LAUNCH:
            start = rand_time(rng, d, 20.2, 23.8)
        elif topic == "promo_glitch":
            start = rand_time(rng, d, 9, 23.5)
        else:
            start = sample_time(rng, d)
        if any(abs((start - t0).total_seconds()) < 86400 for t0 in last_seen.get(c["id"], [])):
            c = fresh()
            hook = make_hook(rng, c["gender"], week)
            sub, products, brief, ex = cake_sub(rng, topic, d, c, hook)
        last_seen.setdefault(c["id"], []).append(start)
        if c not in reuse_pool:
            reuse_pool.append(c)
        area = ex.get("area") or c["area"]
        chan_w = [("whatsapp", 62), ("instagram", 20), ("web_chat", 18)]
        if topic in ("order_status", "order_change", "delivery_fee", "payment_issue", "promo_glitch"):
            chan_w = [("whatsapp", 88), ("instagram", 4), ("web_chat", 8)]
        if topic in ("swap_pistachio", "sold_out", "demand_gap") or (topic == "allergens" and week >= 3):
            chan_w = [("whatsapp", 48), ("instagram", 36), ("web_chat", 16)]
        if topic == "misc" and sub == "supplier_pitch":
            chan_w = [("whatsapp", 40), ("instagram", 60)]
        channel = wchoice(rng, chan_w)
        prefill = None
        if channel == "web_chat":
            pid = products[0] if products else rng.choice(avail(["P01", "P03", "P08"], d) + [None, None])
            entry = {"source": "website_chat_widget", "page": f"/products/{SLUG[pid]}" if pid else rng.choice(["/", "/collections/whole-cakes", "/collections/slice-boxes"])}
            if pid:
                entry["product_id"] = pid
        elif channel == "whatsapp":
            if products and topic not in ("order_status", "order_change", "payment_issue") and rng.random() < 0.5:
                pid = products[0]
                entry = {"source": "website_whatsapp_button", "product_id": pid, "page": f"/products/{SLUG[pid]}"}
                prefill = f"Hi Kek Kita! I'd like to ask about: {PNAME[pid]} https://kekkita.example/products/{SLUG[pid]}"
            else:
                entry = {"source": "whatsapp_direct"}
        else:
            entry = {"source": "instagram", "via": rng.choice(["post comment → DM", "story reply", "DM", "DM"])}
        staff, first_reply, after_hours, band = cake_staff_delay(rng, start, week)
        outcome, reason = cake_outcome(rng, topic, sub, ex, start, first_reply)
        if first_reply.date() > CAKE_END and outcome in ORDERED:
            outcome, reason = "undecided", "no_reply_before_window_end"
        secondary = None
        if outcome != "post_purchase" and topic not in ("misc", "bulk_order", "sold_out", "promo_glitch", "payment_issue") and rng.random() < 0.15:
            sec = wchoice(rng, [(x, w) for x, w in [("same_day", 30), ("delivery_area", 15), ("halal", 12), ("servings", 10), ("payment", 10), ("findability", 13), ("storage", 10)] if x != topic])
            ssub, sprod, sbrief, sex = cake_sub(rng, sec, d, c, hook)
            if sec == "delivery_area":
                ssub, sbrief, sex = "in_zone_check", f"Also asks whether they deliver to {c['area']} and the fee.", {"area": c["area"], "zone": ZONE_OF[c["area"]]}
            skey = CAKE_TOPICS[sec][1]
            if skey.endswith(":*"):
                skey = skey[:-1] + (sex.get("findability_item") or sex.get("demand_item") or ssub)
            sprev = rng.random() < CAKE_TOPICS[sec][3] * WEBSITE_FACTOR[entry["source"]]
            secondary = {"topic": sec, "sub": ssub, "category": CAKE_TOPICS[sec][0], "key": skey, "preventable_if_fixed": sprev, "brief": sbrief}
        pkey = key[:-1] + (ex.get("demand_item") or ex.get("findability_item") or sub) if key.endswith(":*") else key
        also = []
        if topic == "swap_durian":
            also.append("demand_gap:durian")
        if topic == "allergens" and sub in ("egg_allergy", "lactose", "gluten_free"):
            also.append({"egg_allergy": "demand_gap:eggless_vegetarian", "lactose": "demand_gap:dairy_free", "gluten_free": "demand_gap:gluten_free"}[sub])
        if topic == "swap_pistachio":
            also.append("demand_gap:pistachio_slices")
        pp = prev * WEBSITE_FACTOR[entry["source"]]
        if topic == "allergens" and sub in ("egg_allergy", "lactose", "gluten_free"):
            pp *= 0.5
        if topic == "halal" and sub == "has_certificate":
            pp *= 0.8
        preventable = rng.random() < pp
        fixed = if_fixed(rng, IF_FIXED, topic, outcome)
        asks = [{"role": "primary", "topic": topic, "sub": sub, "category": cat, "key": pkey, "preventable_if_fixed": preventable, "if_fixed": fixed}]
        if secondary:
            asks.append({"role": "secondary", "topic": secondary["topic"], "sub": secondary["sub"], "category": secondary["category"],
                         "key": secondary["key"], "preventable_if_fixed": secondary["preventable_if_fixed"], "if_fixed": None})
        for k in also:
            asks.append({"role": "also", "topic": topic, "sub": sub, "category": k.split(":")[0], "key": k, "preventable_if_fixed": False, "if_fixed": None})
        long_subs = ("damaged_on_arrival", "rider_late", "cancel_refund", "double_order")
        length = wchoice(rng, [("medium", 40), ("long", 60)]) if sub in long_subs else wchoice(rng, [("short", 30), ("medium", 50), ("long", 20)])
        plan.append({
            "id": None, "pack": "cake", "started_at": iso(start), "date": d.isoformat(), "week": week, "weekday": d.strftime("%a"),
            "channel": channel, "entry_point": entry, "prefill_message": prefill,
            "customer_id": c["id"], "customer_display_name": c["ig_handle"] if channel == "instagram" else c["display_name"],
            "customer_gender": c["gender"], "customer_area": area, "language_style": c["style"],
            "staff": staff, "first_reply_at": iso(first_reply), "after_hours": after_hours, "reply_speed": band,
            "length": length, "tone": rng.choice(TONES), "opening": pick_opening(rng, c), "typos": rng.choice(TYPO),
            "brief": brief, "hook": hook, "secondary": {"brief": secondary["brief"]} if secondary else None,
            "outcome": outcome, "outcome_reason": reason,
            "labels": {"topic": topic, "sub": sub, "category": cat, "resolvable_by": pkey, "preventable_if_fixed": preventable,
                       "asks": asks, "products": products,
                       **{k: v for k, v in ex.items() if k in ("swaps", "staff_variant", "demand_item", "findability_item", "party_size", "area", "zone", "quantity")}},
            "extra": {k: v for k, v in ex.items() if k in ("verb_hint",)},
        })
    plan.sort(key=lambda p: p["started_at"])
    for i, p in enumerate(plan):
        p["id"] = f"cake-t{i+1:04d}"
    return plan, customers

# ---------------------------------------------------------------------------
# cake orders
# ---------------------------------------------------------------------------
REMARK_TEMPLATES = ["Swap {s} please", "pls swap {s}", "Tukar {s} ye", "swap: {s}", "As discussed on WhatsApp: {s}", "Can change {s}? Thanks!",
                    "{s}, will pay the top-up", "Change {s}", "{s} (discussed with Aina)", "ganti {s}", "Hi, {s}. Tq!"]

def short_flav(f):
    return {"chocolate_fudge": "choc", "burnt_cheesecake": "burnt cheese", "red_velvet": "red velvet", "pandan_gula_melaka": "pandan",
            "matcha_azuki": "matcha", "lotus_biscoff": "lotus", "mango_passion": "mango", "yam_coconut": "yam"}.get(f, f)

def box_line(qty=1, swaps=None):
    contents = list(DEFAULT_BOX)
    top = 0.0
    for s in swaps or []:
        for _ in range(s.get("count", 1)):
            if s["from"] in contents:
                contents[contents.index(s["from"])] = s["to"]
                top += SURCHARGE.get(s["to"], 0)
    return {"product_id": "P01", "name": PNAME["P01"], "quantity": qty, "unit_price": PRICE["P01"], "selections": {}, "contents": contents}, top

def cake_line(pid, rng, d, size=None):
    line = {"product_id": pid, "name": PNAME[pid], "quantity": 1, "unit_price": PRICE[pid], "selections": {}}
    if pid in WHOLE:
        sz = size or ("9in" if pid != "P08" and rng.random() < 0.2 else "7in")
        line["selections"]["size"] = sz
        if sz == "9in":
            line["unit_price"] += NINE_IN
    elif pid == "P02":
        fl = rng.choice(ALLOWED_TO)
        line["selections"]["flavour"] = fl
        line["unit_price"] += SURCHARGE.get(fl, 0)
        line["quantity"] = rng.choice([1, 2, 2, 3, 4])
    elif pid == "P09":
        line["contents"] = ["chocolate_fudge", "chocolate_fudge", "red_velvet", "red_velvet", "pandan_gula_melaka", "pandan_gula_melaka"]
    elif pid == "P10":
        if rng.random() < (0.45 if cake_week(d) in (2, 3) else 0.2):
            line["selections"]["packaging"] = "gift_box"; line["unit_price"] += 6.0
    elif pid in ("P11", "P12"):
        line["quantity"] = rng.choice([1, 2, 2])
    return line

def add_ons(rng, items, primary, avoid=frozenset()):
    if (primary == "P01" and rng.random() < 0.30) or (primary not in ("P01", "P11", "P12") and rng.random() < 0.10):
        dr = rng.choice(["P11", "P12"])
        items.append({"product_id": dr, "name": PNAME[dr], "quantity": rng.choice([1, 2, 2]), "unit_price": PRICE[dr], "selections": {}})
    if primary in WHOLE:
        if rng.random() < 0.08:
            items.append({"product_id": "P13", "name": PNAME["P13"], "quantity": 1, "unit_price": 8.0, "selections": {}})
        if rng.random() < 0.20:
            items.append({"product_id": "P14", "name": PNAME["P14"], "quantity": 1, "unit_price": 6.0, "selections": {}})
    items[:] = [it for it in items if not (ALLERG.get(it["product_id"], set()) & set(avoid))]

def basket(rng, d, primary=None, avoid=frozenset(), no_addons=False):
    w = cake_week(d)
    if primary is None:
        mix = [("P01", 30), ("P03", 12), ("P04", 6), ("P05", 5), ("P06", 6), ("P07", 6), ("P09", 9), ("P10", 6 if w not in (2, 3) else 15), ("P02", 4)]
        mix = [(p, x) for p, x in mix if not (ALLERG[p] & set(avoid))]
        primary = wchoice(rng, mix)
    if primary == "P01":
        items = [box_line(1 if rng.random() < 0.86 else 2)[0]]
    else:
        items = [cake_line(primary, rng, d)]
    if not no_addons:
        add_ons(rng, items, primary, avoid)
    return items

def zone_fee(subtotal, zone, placed):
    if zone == "A":
        promo = in_range(placed.date(), "2026-11-09", "2026-11-15") and subtotal >= 111
        return 0.0 if (subtotal >= 150 or promo) else 10.0
    return 18.0

def finalize(o):
    sub = round(sum(it["unit_price"] * it["quantity"] for it in o["items"]), 2)
    f = o["fulfilment"]
    o["subtotal"] = sub
    o["delivery_fee"] = zone_fee(sub, f["zone"], parse(o["placed_at"])) if f["method"] == "delivery" else 0.0
    o["adjustments_total"] = round(sum(a["amount"] for a in o["adjustments"]), 2)
    o["total"] = round(sub + o["delivery_fee"] + o["adjustments_total"], 2)
    o["currency"] = "MYR"
    return o

def new_order(rng, placed, cust, items, method=None, area=None, fulfil=None, slot=None, remarks=None, adjustments=None, status="completed"):
    if method is None:
        method = "delivery" if rng.random() < 0.72 else "self_pickup"
    zone = None
    if method == "delivery":
        if area not in ZONE_OF:
            area = cust["area"] if cust["area"] in ZONE_OF else wchoice(rng, HOME_AREAS)
        zone = ZONE_OF[area]
    else:
        area = None
    e = earliest_fulfil(placed, items)
    if fulfil is None:
        if any(it["product_id"] in WHOLE for it in items):
            extra = rng.choice([0, 0, 0, 1, 1, 2, 3, 5])
        else:
            extra = 0 if (e == placed.date() and rng.random() < 0.55) else rng.choice([0, 0, 1, 2]) + (1 if e == placed.date() else 0)
        fulfil = next_service_day(e + timedelta(days=extra))
    o = {"id": None, "placed_at": iso(placed), "customer_id": cust["id"], "channel": "website", "items": items,
         "adjustments": adjustments or [], "remarks": remarks,
         "fulfilment": {"method": method, "date": fulfil.isoformat(), "zone": zone, "area": area,
                        "slot": (slot or rng.choice(["11:00-14:00", "14:00-17:00", "17:00-20:00"])) if method == "delivery" else None},
         "payment_method": wchoice(rng, [("fpx", 42), ("tng_ewallet", 24), ("card", 22), ("duitnow_qr", 12)]),
         "status": status}
    return o

def cake_daily_orders(d):
    base = 44
    w = [0.55, 0.95, 1.0, 1.0, 1.1, 1.3, 1.2][d.weekday()]
    if in_range(d, "2026-10-23", "2026-10-31") or in_range(d, "2026-11-25", "2026-11-29"): w *= 1.08
    if in_range(d, "2026-11-02", "2026-11-15"): w *= 1.12
    if in_range(d, "2026-11-09", "2026-11-10"): w *= 1.3
    if d == date(2026, 11, 11): w *= 1.6
    if in_range(d, "2026-11-12", "2026-11-15"): w *= 1.15
    if in_range(d, "2026-11-16", "2026-11-22"): w *= 0.95
    if d == date(2026, 11, 27): w *= 1.1
    return base * w

def plan_orders_cake(rng, plan, customers, sched):
    cust = {c["id"]: c for c in customers}
    orders = []
    p08_by_day = Counter()
    linked = {}
    for p in plan:
        lab = p["labels"]; topic = lab["topic"]; sub = lab["sub"]
        st = parse(p["started_at"]); fr = parse(p["first_reply_at"])
        oc = p["outcome"]
        c = dict(cust[p["customer_id"]]); c["area"] = p["customer_area"]
        prods = lab.get("products") or []
        made = []
        if oc in ORDERED:
            placed = fr + timedelta(minutes=rng.randint(4, 60))
            if topic == "same_day" and oc == "ordered" and sub == "today_delivery":
                placed = max(fr + timedelta(minutes=2), min(placed, at(st.date(), 13, 55)))
            items, remarks, adj, fulfil, method, area = None, None, [], None, None, None
            if topic in ("swap_request", "swap_durian", "swap_pistachio") and oc in ("ordered_with_swap", "ordered_default"):
                sw = None
                if oc == "ordered_with_swap":
                    sw = []
                    for s in lab.get("swaps", []):
                        to = "mango_passion" if s["to"] in ("durian_musang_king", "pistachio_kunafa") else s["to"]
                        frm = s["from"] if s["from"] in DEFAULT_BOX else "chocolate_fudge"
                        sw.append({"from": frm, "to": to, "count": 1 if s["from"] == "all" else s.get("count", 1)})
                line, top = box_line(1, sw)
                items = [line]
                add_ons(rng, items, "P01")
                if sw:
                    txt = ", ".join(f"{short_flav(s['from'])} → {short_flav(s['to'])}" + (f" x{s['count']}" if s.get("count", 1) > 1 else "") for s in sw)
                    remarks = rng.choice(REMARK_TEMPLATES).format(s=txt)
                    if top > 0:
                        adj = [{"type": "swap_top_up", "amount": round(top, 2), "paid_via": "payment_link_after_order"}]
            elif topic in ("swap_pistachio", "sold_out"):
                items = [cake_line("P08", rng, st.date())]
            elif topic == "allergens":
                if sub == "pistachio_peanut":
                    items = [cake_line("P08", rng, st.date())]
                elif sub in ("pistachio_nut_trace", "which_no_nuts_kid", "slice_box_nuts"):
                    items = basket(rng, st.date(), rng.choice(["P03", "P04", "P05", "P06", "P07", "P01", "P09"]), avoid={"tree_nuts"})
                elif sub == "coconut_allergy":
                    items = basket(rng, st.date(), rng.choice(["P03", "P04", "P06", "P07"]), avoid={"coconut"})
                else:
                    items = basket(rng, st.date())
            elif topic == "findability":
                fi = lab.get("findability_item")
                if fi == "single_slice":
                    items = [cake_line("P02", rng, st.date())]
                elif fi == "message_plaque":
                    items = [cake_line(rng.choice(["P03", "P04", "P06"]), rng, st.date()), {"product_id": "P13", "name": PNAME["P13"], "quantity": 1, "unit_price": 8.0, "selections": {}}]
                    remarks = rng.choice(["Plaque: Happy Birthday Mama", "Plaque message: Happy 30th Jess!", "Plaque: Selamat Bersara", "Plaque: Congrats Dr Amir", "Plaque: Happy Anniversary"])
                else:
                    items = [cake_line(rng.choice(["P03", "P04", "P06"]), rng, st.date()), {"product_id": "P14", "name": PNAME["P14"], "quantity": 1, "unit_price": 6.0, "selections": {}}]
            elif topic == "bundle":
                items = [box_line(2 if sub == "two_boxes_discount" else 1)[0]]
                if sub != "two_boxes_discount":
                    items.append({"product_id": "P11", "name": PNAME["P11"], "quantity": 2, "unit_price": 11.0, "selections": {}})
            elif topic == "bulk_order":
                pid = prods[0] if prods else "P01"
                if pid == "P01":
                    items = [box_line(lab.get("quantity", 10))[0]]
                else:
                    items = [cake_line(pid, rng, st.date())]; items[0]["quantity"] = lab.get("quantity", 10)
                fulfil = next_service_day(placed.date() + timedelta(days=rng.choice([3, 4, 5])))
            elif topic == "same_day":
                pid = prods[0]
                if oc == "ordered_other" and pid in WHOLE:
                    pid = rng.choice(["P01", "P09"])
                items = [box_line(1)[0]] if pid == "P01" else [cake_line(pid, rng, st.date())]
                if sub == "today_delivery" and oc == "ordered":
                    fulfil, method = placed.date(), "delivery"
            elif topic == "delivery_area":
                pid = prods[0] if prods else None
                items = basket(rng, st.date(), pid)
                if lab.get("zone") == "out":
                    method = "self_pickup"
                else:
                    method, area = "delivery", lab["area"]
            elif topic in ("delivery_fee", "promo_glitch"):
                method, area = "delivery", lab["area"]
                if topic == "promo_glitch" and sub == "total_just_below_111":
                    items = [box_line(1)[0], {"product_id": "P11", "name": PNAME["P11"], "quantity": 2, "unit_price": 11.0, "selections": {}},
                             {"product_id": "P12", "name": PNAME["P12"], "quantity": 2, "unit_price": 10.0, "selections": {}}]
                elif topic == "promo_glitch":
                    items = [box_line(1)[0], cake_line(rng.choice(["P09", "P10"]), rng, st.date())]
                else:
                    items = basket(rng, st.date(), rng.choice(["P01", "P09", "P10"]), no_addons=True)
            else:
                pid = prods[0] if prods and prods[0] in PNAME and prods[0] not in ("P13", "P14", "P11", "P12") else None
                if pid == "P08" and st.date() < LAUNCH:
                    pid = None
                items = basket(rng, st.date(), pid)
            if any(it["product_id"] == "P08" for it in items):
                so = sched.get(placed.date().isoformat())
                if (so and placed >= so) or p08_by_day[placed.date().isoformat()] >= 14:
                    placed = rand_time(rng, placed.date() + timedelta(days=1), 9.0, 10.5)
                p08_by_day[placed.date().isoformat()] += 1
            if placed.date() > CAKE_END:
                p["outcome"], p["outcome_reason"] = "undecided", "will_order_later"
                for a in lab["asks"]:
                    a["if_fixed"] = None
                continue
            o = new_order(rng, placed, c, items, method=method, area=area, fulfil=fulfil, remarks=remarks, adjustments=adj)
            if topic == "same_day" and sub == "today_delivery" and oc == "ordered":
                o["fulfilment"]["slot"] = "17:00-20:00" if placed.hour >= 12 else rng.choice(["14:00-17:00", "17:00-20:00"])
            made.append(o)
        elif oc == "post_purchase":
            if topic == "order_status":
                fd = st.date()
                if sub == "no_confirmation":
                    placed = st - timedelta(minutes=rng.randint(10, 300))
                    o = new_order(rng, placed, c, basket(rng, placed.date()))
                else:
                    method = "self_pickup" if sub == "pickup_ready" else "delivery"
                    items = basket(rng, fd)
                    if any(it["product_id"] == "P08" for it in items) and fd < FIRST_P08 + timedelta(days=1):
                        items = basket(rng, fd, "P03")
                    whole = any(it["product_id"] in WHOLE for it in items)
                    back = rng.choice([2, 3, 4, 5]) if whole else rng.choice([0, 1, 1, 2])
                    pd = fd - timedelta(days=back)
                    if back == 0 or (whole and back == 2):
                        placed = rand_time(rng, pd, 8.0, 13.8)
                    else:
                        placed = sample_time(rng, pd)
                    if placed >= st:
                        placed = st - timedelta(minutes=rng.randint(60, 240))
                        if back == 0 and placed.hour >= 14:
                            placed = at(pd, 12, rng.randint(0, 59))
                    slot = None
                    h = st.hour + st.minute / 60
                    if sub == "rider_late":
                        ok = [s for s, e in (("11:00-14:00", 14), ("14:00-17:00", 17), ("17:00-20:00", 20)) if e <= h]
                        slot = ok[-1]
                    elif sub == "where_is_my_order":
                        slot = "11:00-14:00" if h < 14 else ("14:00-17:00" if h < 17 else "17:00-20:00")
                    elif sub in ("damaged_on_arrival", "wrong_item"):
                        slot = "11:00-14:00" if h < 15 else ("14:00-17:00" if h < 18 else "17:00-20:00")
                    o = new_order(rng, placed, c, items, method=method, area=c["area"], fulfil=fd, slot=slot)
                    if sub == "damaged_on_arrival":
                        o["status"] = "completed_with_issue"; o["notes"] = "Arrived damaged; staff offered a replacement slice box or a partial refund."
                    if sub == "wrong_item":
                        o["status"] = "completed_with_issue"; o["notes"] = "Wrong flavour delivered; staff arranged a replacement."
                made.append(o)
            elif topic == "order_change":
                back = rng.choice([1, 1, 2, 3, 4])
                placed = st - timedelta(days=back, minutes=rng.randint(20, 400))
                items = [box_line(1)[0]] if sub in ("change_flavour_after_paid", "add_swap_after_order") else basket(rng, placed.date())
                if any(it["product_id"] == "P08" for it in items) and placed.date() < LAUNCH:
                    items = basket(rng, placed.date(), "P03")
                e = earliest_fulfil(placed, items)
                fd = next_service_day(max(e, st.date() + timedelta(days=rng.choice([1, 2, 2, 3, 4, 6]))))
                o = new_order(rng, placed, c, items, fulfil=fd)
                sv = lab.get("staff_variant", "")
                if sub == "cancel_refund":
                    if sv.startswith("C"):
                        o["status"] = "refunded"
                    elif sv.startswith("A"):
                        o["status"] = "refunded" if (fd - st.date()).days >= 2 else "completed"
                        if o["status"] == "completed":
                            o["notes"] = "Customer asked to cancel less than 2 days before delivery; not allowed."
                    elif sv.startswith("B"):
                        o["notes"] = "Customer asked to cancel; told there are no cancellations after payment."
                    else:
                        o["notes"] = "Customer asked to cancel; staff checked with the owner."
                made.append(o)
                if sub == "double_order":
                    dup = json.loads(json.dumps(o))
                    dup["placed_at"] = iso(placed + timedelta(minutes=rng.randint(1, 4)))
                    if sv.startswith("B"):
                        dup["notes"] = "Duplicate payment; customer was told no refunds after payment, so the second order was moved to a later date."
                        dup["fulfilment"]["date"] = next_service_day(D(o["fulfilment"]["date"]) + timedelta(days=rng.choice([2, 3, 7]))).isoformat()
                    else:
                        dup["status"] = "refunded"
                    made.append(dup)
            elif topic == "payment_issue":
                placed = st - timedelta(minutes=rng.randint(3, 40))
                o = new_order(rng, placed, c, basket(rng, placed.date()), status="payment_failed")
                o["payment_method"] = "fpx"
                o["notes"] = "Payment failed at the bank; customer says money was deducted. Advised that the bank usually reverses it within 3–5 working days."
                made.append(o)
            elif topic == "delivery_fee":
                placed = st - timedelta(minutes=rng.randint(10, 180))
                items = basket(rng, placed.date(), rng.choice(["P01", "P09", "P10"]), no_addons=True)
                made.append(new_order(rng, placed, c, items, method="delivery", area=lab["area"]))
        for o in made:
            orders.append(finalize(o))
        if made:
            linked[p["id"]] = made
    # pistachio bookings to reach the daily order limit on sell-out days
    for d in daterange(LAUNCH, CAKE_END):
        ds = d.isoformat()
        so = sched.get(ds)
        target = 15 if so else (rng.randint(6, 10) if d.weekday() == 0 else rng.randint(9, 13))
        need = target - p08_by_day[ds]
        for k in range(max(0, need)):
            if so:
                start_h = 20.0 if d == LAUNCH else 8.5
                t = so if k == need - 1 else rand_time(rng, d, start_h, so.hour + so.minute / 60)
            else:
                t = rand_time(rng, d, 20.0, 23.9) if d == LAUNCH else sample_time(rng, d)
            items = [cake_line("P08", rng, d)]
            add_ons(rng, items, "P08")
            orders.append(finalize(new_order(rng, t, rng.choice(customers), items)))
            p08_by_day[ds] += 1
    # background orders (separate RNG; about 28% repeat customers)
    brng = random.Random(SEED + 99)
    seen_list = sorted({o["customer_id"] for o in orders})
    seen_set = set(seen_list)
    fresh_iter = (c for c in customers if c["id"] not in seen_set)
    for d in daterange(CAKE_START, CAKE_END):
        target = int(round(cake_daily_orders(d) * (0.93 + brng.random() * 0.14)))
        have = sum(1 for o in orders if o["placed_at"][:10] == d.isoformat() and o["status"] != "payment_failed")
        for _ in range(max(0, target - have)):
            t = sample_time(brng, d)
            if brng.random() < 0.28:
                c = cust[brng.choice(seen_list)]
            else:
                c = next(fresh_iter, None) or brng.choice(customers)
                seen_list.append(c["id"])
            items = basket(brng, d)
            remarks, adj = None, []
            if items[0]["product_id"] == "P01" and brng.random() < 0.16:
                frm, to = wchoice(brng, [(("chocolate_fudge", "mango_passion"), 45), (("matcha_azuki", "mango_passion"), 15), (("chocolate_fudge", "burnt_cheesecake"), 15),
                                         (("matcha_azuki", "burnt_cheesecake"), 10), (("red_velvet", "mango_passion"), 8), (("lotus_biscoff", "red_velvet"), 7)])
                line, top = box_line(1, [{"from": frm, "to": to, "count": 1}])
                items[0] = line
                remarks = brng.choice(REMARK_TEMPLATES).format(s=f"{short_flav(frm)} → {short_flav(to)}")
                if top:
                    adj = [{"type": "swap_top_up", "amount": top, "paid_via": "payment_link_after_order"}]
            orders.append(finalize(new_order(brng, t, c, items, remarks=remarks, adjustments=adj)))
    orders.sort(key=lambda o: o["placed_at"])
    for i, o in enumerate(orders):
        o["id"] = f"KK-{24001 + i}"
    for p in plan:
        ol = linked.get(p["id"], [])
        p["linked_order_id"] = ol[0]["id"] if ol else None
        p["linked_order_ids"] = [o["id"] for o in ol]
    return orders

def cake_events(rng, orders, plan, sched):
    purchases = defaultdict(Counter); units = defaultdict(Counter); revenue = defaultdict(float); n_orders = Counter()
    for o in orders:
        d = o["placed_at"][:10]
        if o["status"] == "payment_failed" or not (CAKE_START.isoformat() <= d <= CAKE_END.isoformat()):
            continue
        n_orders[d] += 1; revenue[d] += o["total"]
        seen = set()
        for it in o["items"]:
            units[d][it["product_id"]] += it["quantity"]
            if it["product_id"] not in seen:
                purchases[d][it["product_id"]] += 1; seen.add(it["product_id"])
    chats_by_prod = defaultdict(Counter)
    for p in plan:
        pid = p["entry_point"].get("product_id")
        if pid and p["channel"] != "instagram":
            chats_by_prod[p["date"]][pid] += 1
    atc_base = {"P01": 0.085, "P02": 0.16, "P03": 0.13, "P04": 0.12, "P05": 0.12, "P06": 0.12, "P07": 0.11, "P08": 0.10, "P09": 0.14, "P10": 0.13,
                "P11": 0.22, "P12": 0.22, "P13": 0.25, "P14": 0.3}
    def c2p(pid, d):
        r = 0.39
        if in_range(d, "2026-11-09", "2026-11-15"): r = 0.44
        if in_range(d, "2026-11-16", "2026-11-22"): r = 0.34
        if pid in ("P11", "P12", "P13", "P14"): r = min(0.85, r * 1.3)
        if pid == "P08" and d.isoformat() in sched: r *= 0.85
        return r
    chat_rate = {"P01": 0.065, "P08": 0.075}
    product_daily, site_daily = [], []
    for d in daterange(CAKE_START, CAKE_END):
        ds = d.isoformat(); tv = tc = 0
        for pid in PNAME:
            if pid == "P08" and d < LAUNCH:
                continue
            pur = purchases[ds][pid]
            r = c2p(pid, d) * (0.92 + rng.random() * 0.16)
            atc = max(pur, int(round(pur / r))) if pur else rng.randint(0, 3)
            rate = atc_base[pid] * (0.9 + rng.random() * 0.2)
            views = int(round(atc / rate)) if atc else rng.randint(5, 30)
            row = {"date": ds, "product_id": pid}
            if pid == "P08":
                hype = 2.6 if in_range(d, "2026-11-02", "2026-11-08") else (2.2 if in_range(d, "2026-11-13", "2026-11-15") else 1.5)
                views = int(views * hype)
            if pid in ("P11", "P12", "P13", "P14"):
                views = max(int(views * 0.35), 3)
            cr = chat_rate.get(pid, 0.018) * (0.85 + rng.random() * 0.3)
            chat_opens = max(chats_by_prod[ds][pid] + rng.randint(0, 2), int(round(views * cr)))
            row.update({"views": views, "chat_opens": chat_opens, "add_to_cart": atc, "orders_containing": pur, "units_sold": units[ds][pid]})
            if pid == "P08":
                so = sched.get(ds)
                row["sold_out_at"] = so.strftime("%H:%M") if so else None
                vws = int(views * max(0.05, min(0.8, (23.5 - (so.hour + so.minute / 60)) / 14.5))) if so else 0
                row["views_while_sold_out"] = vws
                row["notify_me_clicks"] = int(vws * rng.uniform(0.06, 0.11))
            if pid in ("P11", "P12", "P13", "P14"):
                row["note"] = "add_to_cart mostly from the cart cross-sell, so it can exceed page views"
            product_daily.append(row)
            tv += views; tc += chat_opens
        od = n_orders[ds]
        chk_rate = 0.62
        if in_range(d, "2026-11-09", "2026-11-15"): chk_rate = 0.66
        if in_range(d, "2026-11-16", "2026-11-22"): chk_rate = 0.56
        checkouts = int(round(od / (chk_rate * (0.95 + rng.random() * 0.1))))
        carts = int(round(checkouts / (0.62 * (0.96 + rng.random() * 0.08))))
        sessions = int(round(tv / (1.55 + rng.random() * 0.15) / (0.55 + rng.random() * 0.04)))
        site_daily.append({"date": ds, "weekday": d.strftime("%a"), "sessions": sessions, "product_page_views": tv, "chat_opens": tc,
                           "sessions_with_add_to_cart": carts, "checkouts_started": checkouts, "orders": od, "revenue_myr": round(revenue[ds], 2)})
    return site_daily, product_daily

# ===========================================================================
# CLOTHING
# ===========================================================================
CL_START, CL_END = date(2026, 11, 16), date(2026, 11, 29)
CCAT = load("clothing", "catalog.json")
CPNAME = {p["id"]: p["name"] for p in CCAT["products"]}
CPRICE = {p["id"]: p["base_price"] for p in CCAT["products"]}
CSLUG = {p["id"]: p["slug"] for p in CCAT["products"]}
CPROD = {p["id"]: p for p in CCAT["products"]}
SIZES = ["XS", "S", "M", "L", "XL", "XXL"]

def _band(x):
    a, b = x.replace("–", "-").split("-")
    return float(a), float(b)

CHART = {s: {k: _band(v[k]) for k in ("bust", "waist", "hip", "approx_weight_kg")} for s, v in CCAT["size_chart"]["body_measurements"].items()}
STATES = [("Selangor", 30), ("Kuala Lumpur", 18), ("Johor", 10), ("Penang", 6), ("Perak", 6), ("Negeri Sembilan", 5), ("Kedah", 4), ("Kelantan", 5),
          ("Terengganu", 4), ("Pahang", 3), ("Melaka", 3), ("Sabah", 3), ("Sarawak", 3)]
EAST = {"Sabah", "Sarawak", "Labuan"}

def sizes_of(pid):
    return [v["id"] for g in CPROD[pid]["page"]["option_groups"] if g["id"] == "size" for v in g["values"]]

def colours_of(pid):
    return [v["id"] for g in CPROD[pid]["page"]["option_groups"] if g["id"] == "colour" for v in g["values"]]

def unavailable(pid, size, colour, d):
    for t in CPROD[pid]["stock"].get("unavailable_tokens", []):
        parts = dict(x.split(":") for x in t.split("+"))
        if all((k == "size" and v == size) or (k == "colour" and v == colour) for k, v in parts.items()):
            rs = CPROD[pid]["stock"].get("restock", {}).get(t)
            return not (rs and d >= D(rs))
    return False

def correct_size(pid, body, between, want_regular=True):
    av = sizes_of(pid)
    if av == ["FREE"]:
        return "FREE"
    rule = CPROD[pid]["attributes"]["size_rule"]
    i = SIZES.index(body)
    if between and rule["between_sizes"] == "bigger":
        i += 1
    if pid == "C05" and want_regular:
        i += rule["regular_fit_offset"]
    s = SIZES[max(0, min(5, i))]
    if s in av:
        return s
    return av[0] if SIZES.index(s) < SIZES.index(av[0]) else "not_available"

CLOTH_TOPICS = {
    "size_advice":         ("info",       "info:size_guide",      [28, 34], 0.85),
    "wrong_size_exchange": ("policy",     "faq:exchange",         [6, 8],   0.10),
    "fabric":              ("info",       "info:fabric",          [7, 8],   0.70),
    "exchange_question":   ("policy",     "faq:exchange",         [5, 6],   0.80),
    "shipping":            ("policy",     "faq:shipping",         [6, 7],   0.75),
    "order_status":        ("none",       "none:order_status",    [5, 7],   0.00),
    "restock":             ("none",       "none:restock",         [4, 4],   0.00),
    "demand_gap":          ("demand_gap", "demand_gap:*",         [3, 4],   0.00),
    "colour_accuracy":     ("none",       "none:colour_accuracy", [2, 3],   0.00),
    "promo":               ("none",       "none:promo",           [0, 6],   0.00),
    "raya_collection":     ("none",       "none:raya_collection", [0, 3],   0.00),
    "misc":                ("none",       "none:misc",            [2, 2],   0.00),
}

def cloth_sub(rng, topic, d, cust):
    ex = {}
    who = None
    if cust["gender"] == "m":
        bf = rng.choice(["isteri", "mak", "adik perempuan", "tunang", "kakak"])
        ex["buying_for"] = bf
        who = {"isteri": "his wife", "mak": "his mother", "adik perempuan": "his younger sister", "tunang": "his fiancée", "kakak": "his older sister"}[bf]
    if topic == "size_advice":
        prod = wchoice(rng, [("C02", 30), ("C05", 22), ("C01", 18), ("C03", 12), ("C08", 10), ("C07", 5), ("C04", 3)])
        body = wchoice(rng, [("XS", 6), ("S", 18), ("M", 30), ("L", 25), ("XL", 15), ("XXL", 6)])
        between = body != "XXL" and rng.random() < 0.35
        info = wchoice(rng, [("height_weight", 55), ("measurements", 25), ("usual_size_elsewhere", 20)])
        ch = CHART[body]
        nxt = SIZES[min(5, SIZES.index(body) + 1)]
        height = rng.randint(148, 172)
        if info == "height_weight":
            if between:
                lo = CHART[nxt]["approx_weight_kg"][0]; hi = ch["approx_weight_kg"][1]
                weight = int(round(rng.uniform(min(lo, hi), max(lo, hi))))
            else:
                a, b = ch["approx_weight_kg"]
                weight = int(round(rng.uniform(a + 1, b - 1)))
            desc = f"{height} cm, {weight} kg"
        elif info == "measurements":
            if between:
                bust = ch["bust"][1] + 0.5
                waist = CHART[nxt]["waist"][0] + rng.choice([0, 1])
            else:
                bust = round(sum(ch["bust"]) / 2); waist = round(sum(ch["waist"]) / 2)
            desc = f"bust {bust:g} cm, waist {waist:g} cm"
            if prod in ("C03", "C08", "C02"):
                hip = CHART[nxt]["hip"][0] if between else round(sum(ch["hip"]) / 2)
                desc += f", hip {hip:g} cm"
        else:
            desc = f"usually wears {body}" + (f" or {nxt}" if between else "") + " at other shops"
        want_regular = True
        extra = ""
        if prod == "C05":
            want_regular = rng.random() < 0.8
            extra = " Wants a regular (not baggy) fit." if want_regular else " Wants the oversized look."
        cs = correct_size(prod, body, between, want_regular)
        if prod == "C04":
            txt = f"Asks if the free-size Kaftan Damai will fit {who or 'them'} ({desc})."
        else:
            txt = f"Asks which size of the {CPNAME[prod]} to get{' for ' + who if who else ''} ({desc}){', and says they are between two sizes' if between else ''}.{extra}"
        ex.update({"body_size": body, "between_sizes": between, "info_given": info, "correct_size": cs})
        if prod == "C05":
            ex["wants_regular_fit"] = want_regular
        return f"{prod}_{info}", [prod], txt, ex
    if topic == "wrong_size_exchange":
        prod = wchoice(rng, [("C05", 35), ("C02", 30), ("C01", 20), ("C03", 15)])
        problem = {"C05": "too big (didn't realise it's cut oversized)", "C02": "too tight at the bust", "C01": "too loose", "C03": "too tight at the waist"}[prod]
        ex["root_cause"] = "size_info_missing"
        return f"{prod}_wrong_size", [prod], f"Received the {CPNAME[prod]} in their usual size but it is {problem}; wants to exchange for another size.", ex
    if topic == "fabric":
        prod = wchoice(rng, [("C01", 35), ("C06", 30), ("C02", 20), ("C04", 15)])
        q = {"C01": "whether the white linen shirt is see-through", "C06": "whether the bawal is 'jarang' (sheer) and needs an inner",
             "C02": "what fabric the kurung is and whether it's lined or hot to wear", "C04": "whether the kaftan creases easily and if it's see-through"}[prod]
        return f"{prod}_fabric", [prod], f"Asks {q}.", ex
    if topic == "exchange_question":
        return "pre_purchase_exchange", [], "Before buying, asks what happens if the size doesn't fit: can they exchange or get a refund?", ex
    if topic == "shipping":
        v = wchoice(rng, [("east_malaysia", 50), ("how_many_days", 30), ("free_shipping", 20)])
        if v == "east_malaysia":
            city, state = rng.choice([("Kota Kinabalu", "Sabah"), ("Sandakan", "Sabah"), ("Kuching", "Sarawak"), ("Miri", "Sarawak"), ("Sibu", "Sarawak"), ("Labuan", "Labuan")])
            ex["state"] = state
            return v, [], f"Lives in {city}; asks the shipping fee and how many days it takes.", ex
        return v, [], {"how_many_days": "Needs the outfit for a kenduri next weekend; asks how fast shipping is.", "free_shipping": "Asks if there is free shipping."}[v], ex
    if topic == "order_status":
        return "where_is_parcel", [], "Asks where their parcel is and for the tracking number.", ex
    if topic == "restock":
        opts = [("tudung_lilac", 40), ("cardigan_charcoal_xl", 30)]
        if d < date(2026, 11, 20):
            opts.append(("kurung_emerald_xs", 40))
        v = wchoice(rng, opts)
        txt = {"kurung_emerald_xs": "Wants the Kurung Seri in emerald, size XS, which shows out of stock.",
               "tudung_lilac": "Asks when the lilac Bawal Lembut will be restocked.", "cardigan_charcoal_xl": "Wants the charcoal Cardigan Rintik in XL (out of stock)."}[v]
        return v, [{"kurung_emerald_xs": "C02", "tudung_lilac": "C06", "cardigan_charcoal_xl": "C07"}[v]], txt, ex
    if topic == "demand_gap":
        v = wchoice(rng, [("plus_size_3xl_4xl", 50), ("kids_matching", 25), ("petite_length", 15), ("baju_melayu", 10)])
        txt = {"plus_size_3xl_4xl": "Asks if the Kurung Seri or the linen shirt comes in 3XL or 4XL.", "kids_matching": "Wants a matching kurung for their daughter (kids' sizes).",
               "petite_length": "Is 148 cm tall; asks for a petite or shorter-length kurung.", "baju_melayu": "Asks if they sell a matching baju melayu for men."}[v]
        ex["demand_item"] = v
        return v, [], txt, ex
    if topic == "colour_accuracy":
        return "colour_real", [], "Asks if the dusty pink or sage colour in real life looks the same as the photo.", ex
    if topic == "promo":
        v = wchoice(rng, [("code_not_working", 50), ("code_with_free_shipping", 50)])
        return v, [], {"code_not_working": "The sale code BENANG15 isn't working at checkout.",
                       "code_with_free_shipping": "Asks whether free shipping still applies when using BENANG15."}[v], ex
    if topic == "raya_collection":
        return "raya_2027", [], "Asks when the Raya 2027 collection will be released and whether they can pre-order.", ex
    v = wchoice(rng, [("compliment", 50), ("collab_request", 30), ("hello_only", 20)])
    return v, [], {"compliment": "Says the kurung they bought fits perfectly; thank-you message.", "collab_request": "A micro-influencer asking for a collaboration.",
                   "hello_only": "Says hi and asks a vague question, then disappears."}[v], ex

def cloth_outcome(rng, topic, sub, ex):
    if topic == "size_advice":
        if ex.get("correct_size") == "not_available":
            return ("no_order", "size_not_available")
        return wchoice(rng, [(("ordered", "size_clear"), 58), (("undecided", "will_think"), 24), (("no_order", "unsure_of_fit"), 18)])
    if topic in ("wrong_size_exchange", "order_status"):
        return ("post_purchase", sub)
    if topic == "fabric":
        return wchoice(rng, [(("ordered", "info_ok"), 55), (("no_order", "too_sheer_or_unsure"), 20), (("undecided", "will_think"), 25)])
    if topic == "exchange_question":
        return wchoice(rng, [(("ordered", "reassured"), 60), (("undecided", "will_think"), 40)])
    if topic == "shipping":
        return wchoice(rng, [(("ordered", "info_ok"), 55), (("undecided", "will_think"), 30), (("no_order", "too_slow_or_expensive"), 15)])
    if topic == "restock":
        return wchoice(rng, [(("no_order", "out_of_stock"), 50), (("ordered_other", "other_colour_or_size"), 25), (("undecided", "wait_restock"), 25)])
    if topic == "demand_gap":
        return ("no_order", "not_sold")
    if topic == "promo":
        return ("ordered", sub)
    return ("n_a", sub)

CL_IF_FIXED = {("size_advice", "undecided"): (0.5, "ordered", "size_clear_on_page"), ("size_advice", "no_order"): (0.4, "ordered", "size_clear_on_page"),
               ("fabric", "undecided"): (0.4, "ordered", "fabric_info_on_page"), ("exchange_question", "undecided"): (0.4, "ordered", "exchange_policy_on_page"),
               ("shipping", "undecided"): (0.3, "ordered", "shipping_info_on_page")}

def cl_hours(day):
    if day in (date(2026, 11, 28), date(2026, 11, 29)):
        return (10, 18)
    return {0: (9, 18), 1: (9, 18), 2: (9, 18), 3: (9, 18), 4: (9, 18), 5: (10, 14), 6: None}[day.weekday()]

def cloth_staff_delay(rng, start):
    d = start.date()
    t = start.hour + start.minute / 60
    h = cl_hours(d)
    staff_for = lambda day: "syaz" if day.weekday() in (2, 4, 5) else "hana"
    if h and h[0] <= t < h[1]:
        mins = max(1, rng.lognormvariate(math.log(12), 0.9))
        reply = start + timedelta(minutes=mins)
        if reply.hour + reply.minute / 60 < h[1]:
            return staff_for(d), reply, False, ("quick" if mins < 20 else "slow")
    nd = d if (h and t < h[0]) else d + timedelta(days=1)
    while cl_hours(nd) is None:
        nd += timedelta(days=1)
    reply = at(nd, cl_hours(nd)[0]) + timedelta(minutes=rng.randint(5, 70))
    return staff_for(nd), reply, True, ("next_morning" if (reply - start) < timedelta(hours=20) else "next_working_day")

def plan_clothing(rng):
    customers = make_customers(rng, 1400, "BSC", lambda r: wchoice(r, STATES), [("malay", 0.88), ("chinese", 0.06), ("indian", 0.04), ("other", 0.02)], 0.90, clothing=True)
    slots = []
    for wk in range(2):
        days = [CL_START + timedelta(days=wk * 7 + i) for i in range(7)]
        for topic, (cat, key, counts, prev) in CLOTH_TOPICS.items():
            def wf(d, topic=topic):
                w = [1.0, 1.0, 1.0, 1.0, 1.1, 1.2, 1.15][d.weekday()]
                if in_range(d, "2026-11-25", "2026-11-30"): w *= 1.1
                if in_range(d, "2026-11-27", "2026-11-29"): w *= 1.5
                if topic == "promo" and not in_range(d, "2026-11-27", "2026-11-29"): return 0
                if topic == "raya_collection" and d < date(2026, 11, 23): return 0
                return w
            for d in spread_over_week(rng, counts[wk], days, wf):
                slots.append((topic, d))
    rng.shuffle(slots)
    fresh_iter = iter(customers)
    used = []
    plan = []
    def fresh(malay_only=False):
        while True:
            c = next(fresh_iter)
            if not malay_only or c["group"] == "malay":
                return c
    for topic, d in slots:
        cat, key, counts, prev = CLOTH_TOPICS[topic]
        start = sample_time(rng, d)
        c = rng.choice(used) if (used and rng.random() < (0.4 if topic in ("wrong_size_exchange", "order_status") else 0.12)) else fresh()
        sub, products, brief, ex = cloth_sub(rng, topic, d, c)
        if c["group"] != "malay" and products and products[0] in ("C02", "C04", "C06", "C08"):
            c = fresh(malay_only=True)
            sub, products, brief, ex = cloth_sub(rng, topic, d, c)
        if c not in used:
            used.append(c)
        outcome, reason = cloth_outcome(rng, topic, sub, ex)
        channel = wchoice(rng, [("whatsapp", 55), ("instagram", 30), ("web_chat", 15)])
        prefill = None
        if channel == "web_chat":
            pid = products[0] if products else None
            entry = {"source": "website_chat_widget", "page": f"/products/{CSLUG[pid]}" if pid else "/"}
            if pid:
                entry["product_id"] = pid
        elif channel == "whatsapp" and products and rng.random() < 0.45 and topic not in ("wrong_size_exchange", "order_status"):
            pid = products[0]
            entry = {"source": "website_whatsapp_button", "product_id": pid, "page": f"/products/{CSLUG[pid]}"}
            prefill = f"Hi Benang Studio! I'm interested in: {CPNAME[pid]} https://benangstudio.example/products/{CSLUG[pid]}"
        elif channel == "instagram":
            entry = {"source": "instagram", "via": rng.choice(["post comment → DM", "story reply", "DM"])}
        else:
            entry = {"source": "whatsapp_direct"}
        staff, reply, after_hours, band = cloth_staff_delay(rng, start)
        if reply.date() > CL_END and outcome in ORDERED:
            outcome, reason = "undecided", "no_reply_before_window_end"
        area = ex.get("state") or c["area"]
        rb = key[:-1] + ex.get("demand_item", sub) if key.endswith(":*") else key
        preventable = rng.random() < prev * WEBSITE_FACTOR[entry["source"]]
        fixed = if_fixed(rng, CL_IF_FIXED, topic, outcome)
        asks = [{"role": "primary", "topic": topic, "sub": sub, "category": cat, "key": rb, "preventable_if_fixed": preventable, "if_fixed": fixed}]
        if topic == "wrong_size_exchange":
            asks.append({"role": "also", "topic": topic, "sub": sub, "category": "info", "key": "info:size_guide", "preventable_if_fixed": rng.random() < 0.6, "if_fixed": None})
        plan.append({
            "id": None, "pack": "clothing", "started_at": iso(start), "date": d.isoformat(), "week": (d - CL_START).days // 7 + 1, "weekday": d.strftime("%a"),
            "channel": channel, "entry_point": entry, "prefill_message": prefill, "customer_id": c["id"],
            "customer_display_name": c["ig_handle"] if channel == "instagram" else c["display_name"], "customer_gender": c["gender"],
            "customer_area": area, "language_style": c["style"], "staff": staff, "first_reply_at": iso(reply),
            "after_hours": after_hours, "reply_speed": band, "length": wchoice(rng, [("short", 30), ("medium", 50), ("long", 20)]),
            "tone": rng.choice(TONES), "opening": pick_opening(rng, c), "typos": rng.choice(TYPO),
            "brief": brief, "hook": None, "secondary": None, "outcome": outcome, "outcome_reason": reason,
            "labels": {"topic": topic, "sub": sub, "category": cat, "resolvable_by": rb, "preventable_if_fixed": preventable, "asks": asks, "products": products,
                       **{k: v for k, v in ex.items() if k in ("body_size", "between_sizes", "info_given", "correct_size", "wants_regular_fit", "demand_item", "root_cause", "buying_for", "state")}},
            "extra": {},
        })
    plan.sort(key=lambda p: p["started_at"])
    for i, p in enumerate(plan):
        p["id"] = f"clothing-t{i+1:04d}"
    return plan, customers

def plan_orders_clothing(rng, plan, customers):
    cust = {c["id"]: c for c in customers}
    orders, linked = [], {}
    def basket(r, d, primary=None, size=None):
        primary = primary or wchoice(r, [("C02", 22), ("C01", 15), ("C06", 18), ("C03", 12), ("C05", 12), ("C08", 9), ("C04", 7), ("C07", 5)])
        opts = sizes_of(primary)
        sz, col = None, None
        for _ in range(30):
            sz = size or wchoice(r, [(s, {"XS": 6, "S": 18, "M": 30, "L": 25, "XL": 15, "XXL": 6, "FREE": 1, "45in": 1}[s]) for s in opts])
            col = r.choice(colours_of(primary))
            if not unavailable(primary, sz, col, d):
                break
        items = [{"product_id": primary, "name": CPNAME[primary], "quantity": 1, "unit_price": CPRICE[primary], "selections": {"size": sz, "colour": col}}]
        if r.random() < 0.35 and primary != "C06":
            cols = [x for x in colours_of("C06") if not unavailable("C06", "45in", x, d)]
            items.append({"product_id": "C06", "name": CPNAME["C06"], "quantity": r.choice([1, 2]), "unit_price": 29.0, "selections": {"size": "45in", "colour": r.choice(cols)}})
        return items
    def mk(r, placed, cid, items, state):
        d = placed.date()
        sub = sum(i["unit_price"] * i["quantity"] for i in items)
        disc = round(sub * 0.15, 2) if (in_range(d, "2026-11-27", "2026-11-29") and r.random() < 0.85) else 0.0
        after = sub - disc
        fee = 15.0 if state in EAST else (0.0 if after >= 150 else 8.0)
        return {"id": None, "placed_at": iso(placed), "customer_id": cid, "channel": "website", "items": items, "subtotal": round(sub, 2),
                "discount": disc, "discount_code": "BENANG15" if disc else None, "shipping_fee": fee, "total": round(after + fee, 2), "currency": "MYR",
                "ship_to_state": state, "payment_method": wchoice(r, [("fpx", 45), ("tng_ewallet", 22), ("card", 23), ("duitnow_qr", 10)]),
                "status": "completed", "exchange": None}
    for p in plan:
        lab = p["labels"]; st = parse(p["started_at"]); fr = parse(p["first_reply_at"])
        state = p["customer_area"]
        prim = (lab.get("products") or [None])[0]
        if p["outcome"] in ORDERED:
            placed = fr + timedelta(minutes=rng.randint(5, 120))
            size = lab.get("correct_size") if lab["topic"] == "size_advice" and lab.get("correct_size") not in (None, "not_available") else None
            if lab["topic"] == "restock":
                prim = prim  # bought another colour or size of the same item
            o = mk(rng, placed, p["customer_id"], basket(rng, placed.date(), prim, size), state)
            orders.append(o); linked[p["id"]] = o
        elif p["outcome"] == "post_purchase":
            placed = st - timedelta(days=rng.choice([3, 4, 5, 6]), minutes=rng.randint(10, 500))
            items = basket(rng, placed.date(), prim)
            o = mk(rng, placed, p["customer_id"], items, state)
            if lab["topic"] == "wrong_size_exchange":
                pid = items[0]["product_id"]; opts = sizes_of(pid)
                down = pid in ("C05", "C01")
                cur = items[0]["selections"]["size"]
                i = opts.index(cur)
                if (down and i == 0) or (not down and i == len(opts) - 1):
                    cur = opts[1] if down else opts[-2]
                    items[0]["selections"]["size"] = cur
                    i = opts.index(cur)
                o["exchange"] = {"requested_at": p["started_at"], "from_size": cur, "to_size": opts[i - 1] if down else opts[i + 1], "reason": "wrong_size"}
            orders.append(o); linked[p["id"]] = o
    brng = random.Random(SEED + 7)
    seen = sorted({o["customer_id"] for o in orders})
    seen_set = set(seen)
    fresh = (c for c in customers if c["id"] not in seen_set)
    for d in daterange(CL_START, CL_END):
        w = [1.0, 0.95, 0.95, 1.0, 1.05, 1.15, 1.1][d.weekday()]
        if in_range(d, "2026-11-25", "2026-11-30"): w *= 1.1
        if in_range(d, "2026-11-27", "2026-11-29"): w *= 1.4
        target = int(round(14 * w * (0.9 + brng.random() * 0.2)))
        have = sum(1 for o in orders if o["placed_at"][:10] == d.isoformat())
        for _ in range(max(0, target - have)):
            t = sample_time(brng, d)
            if brng.random() < 0.12 and seen:
                c = cust[brng.choice(seen)]
            else:
                c = next(fresh, None) or brng.choice(customers); seen.append(c["id"])
            o = mk(brng, t, c["id"], basket(brng, d), c["area"])
            pid = o["items"][0]["product_id"]
            if pid in ("C05", "C02", "C01") and brng.random() < 0.07:
                cur = o["items"][0]["selections"]["size"]; opts = sizes_of(pid); i = opts.index(cur)
                new = (opts[i - 1] if i > 0 else None) if pid in ("C05", "C01") else (opts[i + 1] if i + 1 < len(opts) else None)
                if new:
                    o["exchange"] = {"requested_at": None, "from_size": cur, "to_size": new, "reason": "wrong_size (arranged by phone)"}
            orders.append(o)
    orders.sort(key=lambda o: o["placed_at"])
    for i, o in enumerate(orders):
        o["id"] = f"BS-{5001 + i}"
    for p in plan:
        o = linked.get(p["id"])
        p["linked_order_id"] = o["id"] if o else None
        p["linked_order_ids"] = [o["id"]] if o else []
    return orders

def cloth_events(rng, orders, plan):
    pur = defaultdict(Counter); units = defaultdict(Counter); rev = defaultdict(float); n = Counter()
    for o in orders:
        d = o["placed_at"][:10]
        if not (CL_START.isoformat() <= d <= CL_END.isoformat()):
            continue
        n[d] += 1; rev[d] += o["total"]
        seen = set()
        for it in o["items"]:
            units[d][it["product_id"]] += it["quantity"]
            if it["product_id"] not in seen:
                pur[d][it["product_id"]] += 1; seen.add(it["product_id"])
    chats = defaultdict(Counter)
    for p in plan:
        pid = p["entry_point"].get("product_id")
        if pid and p["channel"] != "instagram":
            chats[p["date"]][pid] += 1
    atc_base = {"C01": 0.09, "C02": 0.07, "C03": 0.10, "C04": 0.09, "C05": 0.11, "C06": 0.16, "C07": 0.08, "C08": 0.09}
    rows, site = [], []
    for d in daterange(CL_START, CL_END):
        ds = d.isoformat(); tv = tc = 0
        for pid in CPNAME:
            pu = pur[ds][pid]
            atc = max(pu, int(round(pu / (0.28 * (0.9 + rng.random() * 0.2))))) if pu else rng.randint(0, 3)
            views = int(round(atc / (atc_base[pid] * (0.9 + rng.random() * 0.2)))) if atc else rng.randint(4, 20)
            cr = (0.045 if pid in ("C02", "C01", "C05") else 0.02) * (0.85 + rng.random() * 0.3)
            co = max(chats[ds][pid] + rng.randint(0, 1), int(round(views * cr)))
            rows.append({"date": ds, "product_id": pid, "views": views, "chat_opens": co, "add_to_cart": atc, "orders_containing": pu, "units_sold": units[ds][pid]})
            tv += views; tc += co
        ch = int(round(n[ds] / (0.55 * (0.95 + rng.random() * 0.1))))
        site.append({"date": ds, "weekday": d.strftime("%a"), "sessions": int(round(tv / 1.7 / (0.6 + rng.random() * 0.04))), "product_page_views": tv,
                     "chat_opens": tc, "sessions_with_add_to_cart": int(round(ch / 0.5)), "checkouts_started": ch, "orders": n[ds], "revenue_myr": round(rev[ds], 2)})
    return site, rows

# ===========================================================================
# outputs
# ===========================================================================
def order_summary(ol, pack):
    if not ol:
        return None
    o = ol[0]
    items = []
    for it in o["items"]:
        sel = ", ".join(f"{k}: {v}" for k, v in it.get("selections", {}).items())
        line = f'{it["quantity"]} x {it["name"]}' + (f" ({sel})" if sel else "")
        if it["product_id"] == "P01" and it.get("contents") and it["contents"] != DEFAULT_BOX:
            line += " — slices packed: " + ", ".join(FLAV[c] for c in it["contents"])
        items.append(line)
    out = {"order_id_placeholder": "{ORDER_ID}", "placed_at": o["placed_at"], "items": items, "total_myr": o["total"], "status": o["status"]}
    if pack == "cake":
        f = o["fulfilment"]
        when = f'{f["date"]} ({D(f["date"]).strftime("%a")})'
        out["fulfilment"] = f'{f["method"]} on {when}' + (f', slot {f["slot"]}, to {f["area"]} (zone {f["zone"]}, delivery fee RM{o["delivery_fee"]:.2f})' if f["method"] == "delivery" else " at the SS2 counter")
        if o.get("remarks"): out["remarks"] = o["remarks"]
        if o.get("adjustments"): out["top_up"] = f'RM{o["adjustments_total"]:.2f} swap top-up paid via payment link'
        if o.get("notes"): out["notes"] = o["notes"]
        if len(ol) > 1: out["duplicate_order"] = {"status": ol[1]["status"], "note": "second identical payment a few minutes later"}
    else:
        out["ship_to_state"] = o["ship_to_state"]; out["shipping_fee"] = o["shipping_fee"]
        if o.get("discount"): out["discount"] = f'RM{o["discount"]:.2f} with {o["discount_code"]}'
        if o.get("exchange"): out["exchange"] = o["exchange"]
    return out

def stats(plan, orders, pack):
    by_week = defaultdict(Counter)
    for p in plan:
        by_week[p["week"]][p["labels"]["topic"]] += 1
    st = {"threads": len(plan), "per_week_total": {w: sum(c.values()) for w, c in sorted(by_week.items())},
          "per_week_topic": {w: dict(c.most_common()) for w, c in sorted(by_week.items())},
          "channels": dict(Counter(p["channel"] for p in plan)), "language_styles": dict(Counter(p["language_style"] for p in plan)),
          "outcomes": dict(Counter(p["outcome"] for p in plan)), "after_hours": sum(p["after_hours"] for p in plan),
          "with_secondary": sum(1 for p in plan if p["secondary"]), "orders": len(orders),
          "orders_linked_to_chats": sum(len(p["linked_order_ids"]) for p in plan),
          "genders": dict(Counter(p["customer_gender"] for p in plan))}
    cnt = Counter(o["customer_id"] for o in orders)
    st["customers_with_orders"] = len(cnt)
    st["repeat_customer_share"] = round(sum(1 for v in cnt.values() if v > 1) / len(cnt), 3)
    if pack == "cake":
        sw_topics = ("swap_request", "swap_durian", "swap_pistachio")
        st["swap_share_by_week"] = {w: round(sum(c[t] for t in sw_topics) / sum(c.values()), 3) for w, c in sorted(by_week.items())}
        st["swap_share_first_two_weeks"] = round(sum(by_week[w][t] for w in (1, 2) for t in sw_topics) / sum(sum(by_week[w].values()) for w in (1, 2)), 3)
        pairs = Counter()
        for p in plan:
            if p["labels"]["topic"] in sw_topics:
                for s in p["labels"].get("swaps", []):
                    pairs[f'{s["from"]}->{s["to"]}'] += s.get("count", 1) if s["from"] != "all" else 1
        st["swap_pairs"] = dict(pairs.most_common())
        st["staff_variants"] = {f"{k[0]}:{k[1]}": v for k, v in Counter((p["labels"]["topic"], p["labels"].get("staff_variant")) for p in plan if p["labels"].get("staff_variant")).items()}
        p01 = [it for o in orders for it in o["items"] if it["product_id"] == "P01" and o["status"] != "payment_failed"]
        st["slice_box_lines"] = len(p01)
        st["slice_box_lines_with_swaps"] = sum(1 for it in p01 if it.get("contents") != DEFAULT_BOX)
    keys = Counter()
    for p in plan:
        for a in p["labels"]["asks"]:
            keys[a["key"]] += 1
    st["asks_by_key"] = dict(keys.most_common())
    return st

TOPIC_NAMES = {
    "swap_request": "wants different flavours in the slice box", "swap_durian": "wants durian in the slice box", "swap_pistachio": "wants pistachio by the slice or in the box",
    "halal": "asks about halal status", "allergens": "asks about allergens", "servings": "asks how many people a cake serves or its size",
    "delivery_area": "asks whether we deliver to their area", "same_day": "asks about same-day or next-day delivery", "demand_gap": "asks for products we don't sell",
    "order_change": "wants to change or cancel a paid order", "bundle": "asks for combos or sets", "delivery_fee": "complains about the delivery fee",
    "order_status": "asks where their order is", "hours_pickup": "asks about opening hours or pickup", "payment": "asks about payment methods",
    "payment_issue": "had a failed payment", "promo_glitch": "had a promo problem at checkout", "findability": "can't find an item we do sell",
    "sold_out": "finds the pistachio cake sold out", "storage": "asks how to store the cake", "bulk_order": "bulk or corporate order", "misc": "other",
    "size_advice": "asks which size to buy", "wrong_size_exchange": "got the wrong size and wants to exchange", "fabric": "asks about fabric or sheerness",
    "exchange_question": "asks about exchanges before buying", "shipping": "asks about shipping time or fee", "restock": "wants an out-of-stock variant",
    "colour_accuracy": "asks if colours match the photos", "promo": "asks about the sale code", "raya_collection": "asks about the next collection"}

def shopper_brief(pack, plan, orders, st):
    tc = Counter(p["labels"]["topic"] for p in plan)
    tot = sum(tc.values())
    paid = [o for o in orders if o["status"] != "payment_failed"]
    brief = {"store_id": pack,
             "source": "Derived from orders.json and the customer chats (topic shares). Contains no information about planned store changes.",
             "what_customers_ask_about": {TOPIC_NAMES.get(k, k): round(v / tot, 3) for k, v in tc.most_common()},
             "orders": {"count": len(paid), "average_order_value_myr": round(sum(o["total"] for o in paid) / len(paid), 2)}}
    if pack == "cake":
        brief["slice_box"] = {"share_of_orders_with_a_slice_box": round(sum(1 for o in paid if any(i["product_id"] == "P01" for i in o["items"])) / len(paid), 3),
                              "share_of_slice_box_lines_with_flavour_changes": round(st["slice_box_lines_with_swaps"] / max(1, st["slice_box_lines"]), 3),
                              "flavour_changes_customers_mention": st["swap_pairs"],
                              "note": "Held-out shopper goals must use flavour changes that are NOT in this list."}
        brief["party_sizes_mentioned"] = dict(sorted(Counter(p["labels"]["party_size"] for p in plan if p["labels"].get("party_size")).items()))
        da = [p for p in plan if p["labels"]["topic"] == "delivery_area"]
        brief["delivery_area_askers"] = {"share_outside_delivery_zones": round(sum(1 for p in da if p["labels"].get("zone") == "out") / max(1, len(da)), 2),
                                         "areas_mentioned": dict(Counter(p["labels"]["area"] for p in da).most_common())}
        brief["fulfilment_mix"] = dict(Counter(o["fulfilment"]["method"] for o in paid))
        brief["allergy_mentions"] = dict(Counter(p["labels"]["sub"] for p in plan if p["labels"]["topic"] == "allergens").most_common())
    else:
        sa = [p for p in plan if p["labels"]["topic"] == "size_advice"]
        tee = [p for p in sa if p["labels"]["products"][0] == "C05"]
        brief["size_questions"] = {"by_product": dict(Counter(p["labels"]["products"][0] for p in sa).most_common()),
                                   "body_sizes": dict(Counter(p["labels"]["body_size"] for p in sa).most_common()),
                                   "share_between_sizes": round(sum(1 for p in sa if p["labels"]["between_sizes"]) / max(1, len(sa)), 2),
                                   "oversized_tee_askers_wanting_a_regular_fit": round(sum(1 for p in tee if p["labels"].get("wants_regular_fit")) / max(1, len(tee)), 2),
                                   "how_they_describe_themselves": dict(Counter(p["labels"]["info_given"] for p in sa).most_common())}
        brief["ship_to_states"] = dict(Counter(o["ship_to_state"] for o in paid).most_common())
    return brief

EFFECTS = {
    "cake": {
        "note": "Simulation assumptions for re-running events after a fix goes live: multiply the baseline rates in events.json by these factors from the day the fix is live. Assumptions, not measurements.",
        "option:slice_swap": {"P01": {"add_to_cart_rate": 1.30, "chat_open_rate": 0.45}, "orders": "swap requests move from remarks and a top-up link to the option group"},
        "approval:pistachio_slices": {"P01": {"add_to_cart_rate": 1.05}, "P08": {"chat_open_rate": 0.8}},
        "info:allergens": {"P08": {"chat_open_rate": 0.7}, "P01": {"chat_open_rate": 0.9}},
        "info:servings": {pid: {"add_to_cart_rate": 1.08, "chat_open_rate": 0.7} for pid in ("P03", "P04", "P05", "P06", "P07")} | {"P08": {"chat_open_rate": 0.8}},
        "faq:halal": {"site": {"chat_opens": 0.95}},
        "faq:delivery_zones": {"site": {"chat_opens": 0.97}, "orders": "unchanged (most askers are outside the zones)"},
        "faq:delivery_timing": {"site": {"chat_opens": 0.96}},
        "faq:opening_hours_pickup": {"site": {"chat_opens": 0.98}},
        "faq:payment": {"site": {"chat_opens": 0.99}},
        "findability:single_slice": {"P02": {"views": 1.6}},
        "findability:message_plaque": {"P13": {"views": 1.8, "add_to_cart_rate": 1.2}},
        "bundle:slice_box_drinks": {"P11": {"add_to_cart_rate": 1.3}, "P12": {"add_to_cart_rate": 1.3}},
        "info:storage": {"site": {"chat_opens": 0.99}},
    },
    "clothing": {
        "note": "Simulation assumptions, as for the cake pack.",
        "info:size_guide": {"C01": {"add_to_cart_rate": 1.12, "chat_open_rate": 0.6}, "C02": {"add_to_cart_rate": 1.15, "chat_open_rate": 0.6},
                            "C03": {"add_to_cart_rate": 1.08, "chat_open_rate": 0.7}, "C05": {"add_to_cart_rate": 1.1, "chat_open_rate": 0.6},
                            "C08": {"add_to_cart_rate": 1.08, "chat_open_rate": 0.7}, "exchanges": "wrong-size exchanges fall by about 70% (10 of 14 wrong-size exchange chats are labelled preventable by the size guide)"},
        "info:fabric": {"C01": {"chat_open_rate": 0.85}, "C06": {"chat_open_rate": 0.85}},
        "faq:exchange": {"site": {"chat_opens": 0.97}},
        "faq:shipping": {"site": {"chat_opens": 0.97}},
    },
}

WHOLE_PAGES = ["product:P03", "product:P04", "product:P05", "product:P06", "product:P07", "product:P08", "category:whole_cakes"]
MATCHERS = {
    "cake": {
        "how_to_use": "An ask is resolved when a LIVE patch matches its key. Placeholders: <ask_product> = the ask's labels.products[0] (or the thread's entry_point.product_id); if the ask has no product, any target matches. A 'store' target matches every ask. A thread's main need is resolved if its primary ask is resolved and preventable, OR any 'also' ask is (alternatives); it disappears only if every secondary ask is also resolved and preventable.",
        "option:slice_swap": {"patch_types": ["add_option_group"], "target": "product:P01", "group_type": "slots", "values_must_include": "every labels.swaps[].to of the thread"},
        "approval:pistachio_slices": {"patch_types": ["add_option_group"], "target_any": ["product:P01", "product:P02"], "values_must_include": ["pistachio_kunafa"], "requires_merchant_approval": True},
        "blocked:durian": {"never": True, "reason": "durian unavailable until 2027-06-01"},
        "faq:halal": {"patch_types": ["add_faq", "add_notice"], "target_any": ["store", "product:*", "category:*"], "must_cite": ["policy:POL-HALAL"]},
        "info:allergens": {"patch_types": ["add_info_block", "add_faq"], "target_any": ["product:<ask_product>", "store"], "must_cite_any": ["catalog:<ask_product>.attributes.allergens", "policy:POL-ALLERGENS"]},
        "info:servings": {"patch_types": ["add_info_block", "update_content", "add_faq"], "target_any": ["product:<ask_product>", "category:whole_cakes"], "must_cite_any": ["catalog:<ask_product>.attributes.sizes"]},
        "info:storage": {"patch_types": ["add_faq", "add_info_block"], "target_any": ["store", "product:*"], "must_cite": ["policy:POL-STORAGE"]},
        "faq:delivery_zones": {"patch_types": ["add_faq", "add_notice"], "target": "store", "must_cite": ["policy:POL-DELIVERY-ZONES"]},
        "faq:delivery_timing": {"patch_types": ["add_faq", "add_notice"], "target_any": ["store", "product:<ask_product>"], "must_cite": ["policy:POL-DELIVERY-TIMING"]},
        "faq:opening_hours_pickup": {"patch_types": ["add_faq", "add_notice"], "target": "store", "must_cite_any": ["policy:POL-OPENING-HOURS", "policy:POL-PICKUP", "policy:POL-DEEPAVALI-2026", "policy:POL-YEAR-END-2026"]},
        "faq:payment": {"patch_types": ["add_faq", "add_notice"], "target_any": ["store", "product:*"], "must_cite": ["policy:POL-PAYMENT"]},
        "findability:single_slice": {"patch_types": ["update_content", "add_info_block", "add_faq"], "target_any": ["product:P01", "category:slice_boxes", "store"], "must_mention_any": ["P02", "Single Slice"]},
        "findability:message_plaque": {"patch_types": ["add_faq", "add_info_block", "update_content"], "target_any": WHOLE_PAGES + ["store"], "must_cite_any": ["policy:POL-MESSAGE-PLAQUE", "catalog:P13"], "must_mention_any": ["Message Plaque", "plaque"]},
        "findability:party_pack": {"patch_types": ["add_faq", "add_info_block", "update_content"], "target_any": WHOLE_PAGES + ["store"], "must_mention_any": ["Party Pack", "P14"]},
        "bundle:slice_box_drinks": {"patch_types": ["add_bundle"], "bundle_must_include": ["P01"], "bundle_must_include_any": ["P11", "P12"], "requires_merchant_approval": True},
        "policy_gap:order_changes": {"requires": "the merchant writes a new policy; then an add_faq citing it on 'store'"},
        "demand_gap:*": {"never": True, "route": "merchant_inbox"},
        "none:*": {"never": True},
    },
    "clothing": {
        "how_to_use": "As for the cake pack.",
        "info:size_guide": {"patch_types": ["add_info_block", "add_faq"], "target_any": ["product:<ask_product>", "category:<ask_product_category>"],
                            "must_cite": ["catalog:size_chart"], "must_cite_any": ["catalog:<ask_product>.attributes", "catalog:<ask_product>.attributes.fit_note", "catalog:<ask_product>.attributes.size_rule", "catalog:<ask_product>.attributes.garment_measurements"],
                            "note": "A store-wide tip that cites only the size chart does not resolve asks about C01, C05 or C07, whose size_rule differs from the general tip."},
        "info:fabric": {"patch_types": ["add_info_block", "add_faq"], "target_any": ["product:<ask_product>"], "must_cite_any": ["catalog:<ask_product>.attributes.fabric", "catalog:<ask_product>.attributes.sheerness", "catalog:<ask_product>.attributes"]},
        "faq:exchange": {"patch_types": ["add_faq", "add_notice"], "target_any": ["store", "product:*"], "must_cite": ["policy:POL-EXCHANGE"]},
        "faq:shipping": {"patch_types": ["add_faq", "add_notice"], "target_any": ["store", "product:*"], "must_cite": ["policy:POL-SHIPPING"]},
        "demand_gap:*": {"never": True, "route": "merchant_inbox"},
        "none:*": {"never": True},
    },
}

# ===========================================================================
# deterministic post-processing (no RNG): keeps the plan the chats were written from unchanged
# ===========================================================================
def rebalance_p08(orders, plan):
    """Cap pistachio bakes at 15 per fulfilment day by moving unlinked orders to the next day with room."""
    linked = {i for p in plan for i in p.get("linked_order_ids", [])}
    cap = Counter()
    for o in orders:
        if o["id"] in linked:
            cap[o["fulfilment"]["date"]] += sum(it["quantity"] for it in o["items"] if it["product_id"] == "P08")
    moved = 0
    for o in sorted(orders, key=lambda x: x["placed_at"]):
        n = sum(it["quantity"] for it in o["items"] if it["product_id"] == "P08")
        if not n or o["id"] in linked:
            continue
        d = D(o["fulfilment"]["date"])
        while cap[d.isoformat()] + n > 15:
            d = next_service_day(d + timedelta(days=1))
        if d.isoformat() != o["fulfilment"]["date"]:
            o["fulfilment"]["date"] = d.isoformat(); moved += 1
        cap[d.isoformat()] += n
    return moved

def working_days_after(d, n):
    while n > 0:
        d += timedelta(days=1)
        if d.weekday() < 5:
            n -= 1
    return d

def fix_clothing_exchange_timing(orders, plan):
    by = {o["id"]: o for o in orders}
    fixed = 0
    for p in plan:
        if p["labels"]["topic"] not in ("wrong_size_exchange", "order_status") or not p.get("linked_order_ids"):
            continue
        o = by[p["linked_order_ids"][0]]
        chat = parse(p["started_at"]).date()
        need = 4 if o["ship_to_state"] in EAST else 2
        if p["labels"]["topic"] == "order_status":
            continue
        for _ in range(30):
            pl = parse(o["placed_at"])
            dispatch = pl.date() if (pl.weekday() < 5 and pl.hour < 12) else working_days_after(pl.date(), 1)
            if working_days_after(dispatch, need) <= chat:
                break
            o["placed_at"] = iso(pl - timedelta(days=1)); fixed += 1
    return fixed

def fix_labels(plan):
    for p in plan:
        lab = p["labels"]
        if lab["topic"] == "storage" and lab["sub"] in ("freeze", "car_journey"):
            lab["preventable_if_fixed"] = False
            lab["asks"][0]["preventable_if_fixed"] = False
        if p["outcome_reason"] == "found_safe_option":
            p["outcome_reason"] = "accepted_trace_risk"

def apply_overrides(pack, orders, finalize_fn):
    path = os.path.join(ROOT, "_build", pack, "order_overrides.json")
    if not os.path.exists(path):
        return 0
    by = {o["id"]: o for o in orders}
    ov = json.load(open(path))
    for x in ov:
        o = by[x["order_id"]]
        for k, v in x["set"].items():
            if k == "fulfilment":
                o["fulfilment"].update(v)
                if pack == "cake" and o["fulfilment"]["method"] == "delivery" and o["fulfilment"].get("area") in ZONE_OF:
                    o["fulfilment"]["zone"] = ZONE_OF[o["fulfilment"]["area"]]
                if o["fulfilment"]["method"] == "self_pickup":
                    o["fulfilment"].update({"zone": None, "area": None, "slot": None})
            else:
                o[k] = v
        if finalize_fn:
            finalize_fn(o)
    return len(ov)

def finalize_clothing(o):
    sub = sum(i["unit_price"] * i["quantity"] for i in o["items"])
    after = sub - o.get("discount", 0)
    o["subtotal"] = round(sub, 2)
    o["shipping_fee"] = 15.0 if o["ship_to_state"] in EAST else (0.0 if after >= 150 else 8.0)
    o["total"] = round(after + o["shipping_fee"], 2)
    return o

def main():
    sched = make_sold_out_schedule(random.Random(SEED + 5))
    rng = random.Random(SEED)
    cake_plan, cake_customers = plan_cake(rng, sched)
    cake_orders = plan_orders_cake(rng, cake_plan, cake_customers, sched)
    rng2 = random.Random(SEED + 1)
    cl_plan, cl_customers = plan_clothing(rng2)
    cl_orders = plan_orders_clothing(rng2, cl_plan, cl_customers)
    # post-processing (no RNG)
    post = {"p08_orders_moved": rebalance_p08(cake_orders, cake_plan),
            "clothing_exchange_orders_shifted": fix_clothing_exchange_timing(cl_orders, cl_plan),
            "cake_overrides": apply_overrides("cake", cake_orders, finalize),
            "clothing_overrides": apply_overrides("clothing", cl_orders, finalize_clothing)}
    fix_labels(cake_plan); fix_labels(cl_plan)
    print("post-processing", post)
    site, prod = cake_events(random.Random(SEED + 11), cake_orders, cake_plan, sched)
    csite, cprod = cloth_events(random.Random(SEED + 12), cl_orders, cl_plan)
    by_id = {o["id"]: o for o in cake_orders + cl_orders}
    for pack, plan, customers, orders, s, pdr, topics in (
            ("cake", cake_plan, cake_customers, cake_orders, site, prod, CAKE_TOPICS),
            ("clothing", cl_plan, cl_customers, cl_orders, csite, cprod, CLOTH_TOPICS)):
        for p in plan:
            p["order"] = order_summary([by_id[i] for i in p["linked_order_ids"]], pack)
        used_ids = {p["customer_id"] for p in plan} | {o["customer_id"] for o in orders}
        dump(os.path.join(ROOT, "_build", pack, "plan.json"), plan)
        dump(os.path.join(ROOT, "_build", pack, "customers.json"), [c for c in customers if c["id"] in used_ids])
        dump(os.path.join(ROOT, "packs", pack, "orders.json"), {"store_id": pack, "currency": "MYR",
             "note": "Website orders sorted by placed_at. A few orders placed up to a week before the window are included because chats in the window refer to them. Orders with status 'payment_failed' were never paid and are not counted in events.json.",
             "count": len(orders), "orders": orders})
        dump(os.path.join(ROOT, "packs", pack, "events.json"), {
            "store_id": pack, "granularity": "day", "timezone": "Asia/Kuala_Lumpur",
            "definitions": {
                "sessions": "Website visits that day.", "product_page_views / views": "Product page views.",
                "chat_opens": "Times the website chat widget or the 'Chat on WhatsApp' button was opened from that page (whether or not a message was sent).",
                "add_to_cart": "Add-to-cart clicks for that product.", "sessions_with_add_to_cart": "Sessions that added anything to the cart.",
                "checkouts_started": "Sessions that reached the checkout page.",
                "orders / orders_containing": "Paid orders by the date they were placed; orders_containing counts orders with at least one of that product.",
                "units_sold": "Units of that product in paid orders.",
                "sold_out_at": "Pistachio cake only: time the day's 15-cake order limit was reached (null if it wasn't).",
                "views_while_sold_out / notify_me_clicks": "Pistachio cake only: page views after it sold out that day, and clicks on 'notify me'."},
            "site_daily": s, "product_daily": pdr})
        tdir = os.path.join(ROOT, "_truth", pack)
        dump(os.path.join(tdir, "topic_spec.json"), {k: {"category": v[0], "key": v[1], "weekly_counts": v[2], "base_preventable_probability": v[3]} for k, v in topics.items()})
        st = stats(plan, orders, pack)
        if pack == "cake":
            st["pistachio_sold_out_days"] = {k: v.strftime("%H:%M") for k, v in sorted(sched.items())}
        dump(os.path.join(tdir, "plan_stats.json"), st)
        dump(os.path.join(tdir, "effects.json"), EFFECTS[pack])
        dump(os.path.join(tdir, "resolution_matchers.json"), MATCHERS[pack])
        dump(os.path.join(ROOT, "_build", pack, "shopper_brief.json"), shopper_brief(pack, plan, orders, st))
        print(pack, json.dumps({k: st[k] for k in ("threads", "per_week_total", "channels", "outcomes", "orders", "orders_linked_to_chats", "repeat_customer_share", "genders")}, ensure_ascii=False))
        if pack == "cake":
            print("  swap share", st["swap_share_by_week"], "first two weeks", st["swap_share_first_two_weeks"])
            print("  top swaps", list(st["swap_pairs"].items())[:5])
            print("  slice box lines with swaps", st["slice_box_lines_with_swaps"], "/", st["slice_box_lines"])

if __name__ == "__main__":
    main()
