#!/usr/bin/env python3
"""Deterministic planner for the `winter` pack (Kabus Travel Wear, the main apparel demo).

Builds, from packs/winter/{store,catalog,policies,calendar}.json:
  _build/winter/plan.json           one entry per chat thread: writer brief + hidden labels
  _build/winter/customers.json      customer pool
  _build/winter/reviews_plan.json   one entry per product review: writer brief
  packs/winter/orders.json          all orders (website, marketplace, WhatsApp) with full lifecycle
  packs/winter/events.json          daily website funnel, marketplace order counts, stock flags
  _truth/winter/*                   topic spec, stats, effects, resolution matchers

After the chat text is written and assembled, `--sync` moves each chat-linked order so it is placed
when the chat says it was (never before the customer says they've ordered), then rebuilds events.json.

Usage:  python3 -I tools/build_winter.py           # plan, orders, events, truth
        python3 -I tools/build_winter.py --sync    # after assemble.py winter
"""
import hashlib, json, math, os, random, re, sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = "+08:00"
SEED = 20261204
PACK = "winter"
START, END = date(2026, 10, 19), date(2026, 11, 29)

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def load(name):
    with open(os.path.join(ROOT, "packs", PACK, name)) as f:
        return json.load(f)

def dump(path, obj, indent=1):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, indent=indent, ensure_ascii=False)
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
    if h2 <= h1:
        h2 = h1 + 0.05
    mins = rng.uniform(h1 * 60, h2 * 60)
    t = datetime.combine(d, time(0, 0)) + timedelta(minutes=mins, seconds=rng.randint(0, 59))
    return min(t, at(d, 23, 59, 30))

def week_of(d):
    return (d - START).days // 7 + 1

def money(x):
    return round(x + 1e-9, 2)

# ---------------------------------------------------------------------------
# store facts
# ---------------------------------------------------------------------------
CAT = load("catalog.json")
POL = {p["id"]: p for p in load("policies.json")["policies"]}
PROD = {p["id"]: p for p in CAT["products"]}
PNAME = {p["id"]: p["name"] for p in CAT["products"]}
SLUG = {p["id"]: p["slug"] for p in CAT["products"]}
PRICE = {p["id"]: p["base_price"] for p in CAT["products"]}
GRADE = CAT["warmth_grades"]
GLABEL = {g: f'{v["label"]} ({v["rated_for"]})' for g, v in GRADE.items()}
COL = CAT["colours"]
GUIDE = POL["POL-WARMTH-GUIDE"]["facts"]["destinations"]
TOP_PRICE = PROD["W01"]["attributes"]["grade_prices"]          # light 39, warm 49, extra 65, ultra 79
LEG_PRICE = PROD["W04"]["attributes"]["grade_prices"]
SOCK_PRICE = {"ankle": 15.0, "crew": 17.0, "knee": 20.0}
SOCK_ID = {"ankle": "W06", "crew": "W07", "knee": "W08"}
DEEPAVALI = {date(2026, 11, 8), date(2026, 11, 9)}
BACKLOG = (date(2026, 11, 14), date(2026, 11, 20))
EAST = {"Sabah", "Sarawak", "Labuan"}
KV_15 = ["Puchong", "Subang Jaya", "Seri Kembangan", "Bukit Jalil", "Sri Petaling", "Cyberjaya", "Putrajaya", "USJ"]
KV_35 = ["Petaling Jaya", "Kuala Lumpur (city)", "Cheras", "Shah Alam", "Kepong", "Ampang", "Setapak", "Kajang", "Bangi", "Klang",
         "Damansara", "Mont Kiara", "Setia Alam", "Wangsa Maju"]
KV_FAR = ["Rawang", "Semenyih", "Sepang", "Kuala Selangor"]
STATES = [("Selangor", 33), ("Kuala Lumpur", 20), ("Johor", 9), ("Penang", 8), ("Perak", 6), ("Negeri Sembilan", 4), ("Melaka", 3),
          ("Kedah", 3), ("Pahang", 2), ("Kelantan", 2), ("Terengganu", 2), ("Sabah", 4), ("Sarawak", 4)]
TOWNS = {"Johor": ["Johor Bahru", "Skudai", "Kulai", "Batu Pahat"], "Penang": ["George Town", "Bayan Lepas", "Butterworth", "Bukit Mertajam"],
         "Perak": ["Ipoh", "Taiping", "Teluk Intan"], "Negeri Sembilan": ["Seremban", "Nilai"], "Melaka": ["Melaka city", "Ayer Keroh"],
         "Kedah": ["Alor Setar", "Sungai Petani"], "Pahang": ["Kuantan", "Bentong"], "Kelantan": ["Kota Bharu"], "Terengganu": ["Kuala Terengganu"],
         "Sabah": ["Kota Kinabalu", "Sandakan", "Tawau"], "Sarawak": ["Kuching", "Miri", "Sibu", "Bintulu"]}

def area_for(rng):
    st = wchoice(rng, STATES)
    if st in ("Selangor", "Kuala Lumpur"):
        town = wchoice(rng, [(t, 3) for t in KV_15] + [(t, 2) for t in KV_35] + [(t, 1) for t in KV_FAR])
        if st == "Kuala Lumpur" and town in ("Puchong", "Subang Jaya", "Seri Kembangan", "Cyberjaya", "Putrajaya", "USJ", "Shah Alam", "Klang", "Kajang", "Bangi", "Setia Alam", "Rawang", "Semenyih", "Sepang", "Kuala Selangor", "Petaling Jaya", "Damansara"):
            st = "Selangor"
        return {"state": st, "town": town}
    return {"state": st, "town": rng.choice(TOWNS[st])}

def express_zone(area):
    t = area["town"]
    if t in KV_15:
        return "within_15km"
    if t in KV_35:
        return "15_35km"
    return None

# ---------------------------------------------------------------------------
# customers (same naming conventions as the other packs)
# ---------------------------------------------------------------------------
NAMES = {
    "malay": {"f": ["Aisyah", "Nurul Ain", "Nur Izzah", "Siti Hajar", "Farah", "Amirah", "Hidayah", "Izzati", "Syafiqah", "Balqis", "Dayana", "Liyana",
                    "Sofea", "Najwa", "Alya", "Insyirah", "Atikah", "Syazwani", "Wani", "Mira", "Zulaikha", "Qistina", "Nadia", "Shahirah", "Iman",
                    "Fatin", "Aqilah", "Hafizah", "Azura", "Hani", "Raihana", "Athirah", "Husna", "Khadijah", "Syuhada", "Ain Nabila", "Nurin"],
              "m": ["Ahmad", "Haziq", "Firdaus", "Hafiz", "Amir", "Danial", "Irfan", "Faiz", "Syahmi", "Aiman", "Khairul", "Shafiq", "Hakim", "Azlan",
                    "Rizal", "Faizal", "Nabil", "Adib", "Kamal", "Hisham", "Luqman", "Imran", "Zikri", "Aqil", "Harith"],
              "father": ["Rahman", "Ismail", "Yusof", "Aziz", "Hamid", "Rashid", "Salleh", "Kamaruddin", "Osman", "Zainal", "Ibrahim", "Hassan",
                         "Abdullah", "Razak", "Jamaluddin", "Hashim", "Sulaiman", "Mustafa", "Halim", "Mohd Noor"]},
    "chinese": {"surname": ["Lim", "Tan", "Wong", "Chan", "Ng", "Teh", "Lee", "Ooi", "Yap", "Goh", "Chong", "Lau", "Khoo", "Cheah", "Leong", "Foo",
                            "Low", "Chew", "Lai", "Tay", "Koh", "Liew", "Soo", "Chin"],
                "f_cn": ["Wei Ling", "Mei Yee", "Jia Hui", "Pei Shan", "Xin Yi", "Hui Min", "Siew Ling", "Li Ying", "Yee Ling", "Shu Fen", "Zi Qi"],
                "m_cn": ["Chee Keong", "Kah Wai", "Jun Hao", "Wen Jie", "Wei Jie", "Kok Leong", "Boon Hock", "Zhi Hao", "Yong Sheng"],
                "f_en": ["Michelle", "Chloe", "Carmen", "Joanne", "Shirley", "Vivian", "Jasmine", "Yvonne", "Grace", "Sharon", "Melissa", "Winnie",
                         "Fiona", "Cheryl", "Stephanie", "Evelyn"],
                "m_en": ["Jason", "Kelvin", "Kenneth", "Ivan", "Daniel", "Eric", "Ben", "Ryan", "Bryan", "Alvin", "Desmond", "Calvin", "Marcus"]},
    "indian": {"f": ["Priya", "Kavitha", "Deepa", "Shalini", "Anusha", "Revathi", "Nisha", "Thivya", "Pavithra", "Saranya", "Malini", "Sangeetha",
                     "Tharshini", "Yamini", "Kalaivani"],
               "m": ["Ravi", "Suresh", "Arjun", "Vinod", "Karthik", "Ganesh", "Prakash", "Dinesh", "Navin", "Hari", "Yugen", "Logesh", "Jeevan"],
               "father": ["Ramasamy", "Subramaniam", "Krishnan", "Muniandy", "Rajendran", "Selvam", "Kumar", "Nair", "Pillai", "Menon", "Naidu"]},
    "other": {"f": ["Rachel", "Joanna", "Kimberly", "Elena", "Sarah", "Felicia", "Jenny", "Clarice", "Hannah", "Melanie"],
              "m": ["Nick", "Adrian", "Tom", "Leon", "Patrick", "Gerald"],
              "last": ["D'Cruz", "Gomez", "Jaimin", "Fernandez", "Rozario", "Martin", "anak Jabu", "Gimbang", "Pereira", "Sipaun"]},
}
STYLE_BY_GROUP = {
    "malay": [("bm_casual", 0.36), ("bm_english_mix", 0.22), ("manglish", 0.22), ("english_casual", 0.14), ("english_formal", 0.06)],
    "chinese": [("manglish", 0.42), ("english_casual", 0.26), ("chinese_english_mix", 0.18), ("english_formal", 0.10), ("bm_english_mix", 0.04)],
    "indian": [("manglish", 0.45), ("english_casual", 0.30), ("english_formal", 0.12), ("bm_english_mix", 0.10), ("bm_casual", 0.03)],
    "other": [("english_casual", 0.45), ("english_formal", 0.20), ("manglish", 0.30), ("bm_english_mix", 0.05)],
}

def make_name(rng, group, gender):
    N = NAMES[group]
    if group == "malay":
        first = rng.choice(N["f"] if gender == "f" else N["m"]); full = f"{first} {rng.choice(N['father'])}"
    elif group == "chinese":
        sur = rng.choice(N["surname"])
        if rng.random() < 0.55:
            first = rng.choice(N["f_en"] if gender == "f" else N["m_en"]); full = f"{first} {sur}"
        else:
            first = rng.choice(N["f_cn"] if gender == "f" else N["m_cn"]); full = f"{sur} {first}"
    elif group == "indian":
        first = rng.choice(N["f"] if gender == "f" else N["m"]); full = f"{first} {rng.choice(N['father'])}"
    else:
        first = rng.choice(N["f"] if gender == "f" else N["m"]); full = f"{first} {rng.choice(N['last'])}"
    return first, full

def display_name(rng, group, gender, first, full):
    style = wchoice(rng, [("first", 34), ("full", 28), ("lower", 10), ("emoji", 9), ("initial", 10), ("parent", 9)])
    last_word = full.split()[-1]
    if style == "first": return first
    if style == "full": return full
    if style == "lower": return (first.split()[0] + "." + last_word[0]).lower()
    if style == "emoji": return f"{first} {rng.choice(['❄️', '✈️', '🌸', '✨', '🍁', '⛄', '🧳', '🌙', '☕'])}"
    if style == "initial": return f"{first} {last_word[0]}."
    if gender == "f":
        return {"malay": rng.choice(["Mama ", "Ummi ", "Mummy "]), "chinese": "Mummy ", "indian": "Amma ", "other": "Mum "}[group] + first.split()[0]
    return {"malay": rng.choice(["Abah ", "Papa "]), "chinese": "Daddy ", "indian": "Appa ", "other": "Dad "}[group] + first.split()[0]

def make_customers(rng, n):
    out, used = [], set()
    for i in range(n):
        g = wchoice(rng, [("malay", 0.45), ("chinese", 0.40), ("indian", 0.10), ("other", 0.05)])
        gender = "f" if rng.random() < 0.66 else "m"
        for _ in range(30):
            first, full = make_name(rng, g, gender)
            if full not in used:
                break
        used.add(full)
        handle = "@" + (first.split()[0] + rng.choice(["", ".", "_"]) + full.split()[-1]).lower().replace("'", "").replace(" ", "") + rng.choice(["", "", str(rng.randint(80, 99)), "_", "x", ".my"])
        out.append({"id": f"KBC{i+1:05d}", "display_name": display_name(rng, g, gender, first, full), "full_name": full, "ig_handle": handle,
                    "group": g, "gender": gender, "style": wchoice(rng, STYLE_BY_GROUP[g]), "area": area_for(rng),
                    "body": body_for(rng, gender)})
    return out

def body_for(rng, gender):
    if gender == "f":
        h = int(round(rng.gauss(158, 6))); w = int(round(rng.gauss(56, 9)))
    else:
        h = int(round(rng.gauss(170, 6.5))); w = int(round(rng.gauss(70, 11)))
    return {"height_cm": max(145, min(190, h)), "weight_kg": max(38, min(110, w))}

# ---------------------------------------------------------------------------
# sizes (computed from the size chart and each product's size rule)
# ---------------------------------------------------------------------------
TOPS = [("XS", 38, 45), ("S", 45, 53), ("M", 53, 62), ("L", 62, 72), ("XL", 72, 84), ("XXL", 84, 96)]
LEGS = [("S", 40, 50, 158), ("M", 48, 58, 165), ("L", 56, 68, 170), ("XL", 66, 80, 173)]
JOHNS = [("S", 52, 62), ("M", 60, 70), ("L", 68, 80), ("XL", 78, 90), ("XXL", 88, 102)]

def top_size(weight, wear_alone=False):
    """W01-style tops: by weight band; between two sizes -> smaller for a base layer, bigger to wear alone."""
    for i, (s, lo, hi) in enumerate(TOPS):
        if lo <= weight < hi:
            near_next = i + 1 < len(TOPS) and weight >= hi - 1
            if near_next and wear_alone:
                return TOPS[i + 1][0], True
            return s, near_next
    return ("XS", False) if weight < 38 else ("not_available", False)

def leg_size(weight, height, style="footed"):
    """W04: by weight (between sizes -> bigger), then height: footed buyers taller than the size's range go one size up;
    if there is no bigger size, recommend footless or stirrup."""
    cands = [i for i, (s, lo, hi, hmax) in enumerate(LEGS) if lo <= weight <= hi]
    if not cands:
        return ("not_available", None) if weight > 80 else ("S", None)
    i = max(cands)
    if style == "footed" and height > LEGS[i][3]:
        if i + 1 < len(LEGS) and weight >= LEGS[i + 1][1] - 6:
            return LEGS[i + 1][0], "size_up_for_height"
        return LEGS[i][0], "footless_or_stirrup_for_height"
    return LEGS[i][0], None

def johns_size(weight):
    cands = [s for s, lo, hi in JOHNS if lo <= weight <= hi]
    if not cands:
        return "S" if weight < 52 else "not_available"
    return cands[-1]

# ---------------------------------------------------------------------------
# chat hours, staff and reply delays
# ---------------------------------------------------------------------------
def chat_hours(d):
    if d in DEEPAVALI:
        return None
    wd = d.weekday()
    if wd < 6:
        return (10, 19)
    return (12, 17) if d >= date(2026, 11, 15) else None

def staff_for(d):
    return "aiman" if d.weekday() < 5 else "kavitha"

def joanne_night(d):
    if d in DEEPAVALI:
        return False
    h = int(hashlib.sha256(f"jo{d}".encode()).hexdigest()[:6], 16) % 100
    return h < (45 if d.weekday() < 5 else 25)

def reply_median(d):
    if in_range(d, "2026-11-11", "2026-11-13") or in_range(d, "2026-11-27", "2026-11-29"):
        return 45
    w = week_of(d)
    return {1: 7, 2: 8, 3: 12, 4: 22, 5: 20, 6: 26}[w]

def staff_reply(rng, start):
    d = start.date(); t = start.hour + start.minute / 60
    h = chat_hours(d)
    if h and h[0] <= t < h[1]:
        mins = max(1, rng.lognormvariate(math.log(reply_median(d)), 0.85))
        reply = start + timedelta(minutes=mins)
        if reply.hour + reply.minute / 60 < h[1]:
            return staff_for(d), reply, False, ("quick" if mins < 15 else ("slow" if mins < 60 else "very_slow"))
    if joanne_night(d) and 19 <= t < 23.2:
        reply = max(start + timedelta(minutes=rng.randint(6, 50)), at(d, 21, rng.randint(0, 40)))
        if reply.hour < 24 and reply.date() == d:
            return "joanne", reply, True, "evening_owner"
    nd = d if (h and t < h[0]) else d + timedelta(days=1)
    while chat_hours(nd) is None:
        nd += timedelta(days=1)
    o = chat_hours(nd)[0]
    backlog = 1.6 if week_of(nd) >= 4 else 1.0
    reply = at(nd, o) + timedelta(minutes=int(rng.randint(3, 75) * backlog))
    return staff_for(nd), reply, True, ("next_morning" if (reply - start) < timedelta(hours=20) else "next_working_day")

TIME_BANDS = [((8, 0), (11, 30), 0.13), ((11, 30), (14, 30), 0.25), ((14, 30), (19, 30), 0.20), ((19, 30), (23, 30), 0.37), ((23, 30), (23, 59), 0.05)]

def sample_time(rng, d):
    (h1, m1), (h2, m2), _ = wchoice(rng, [((a, b, w), w) for a, b, w in TIME_BANDS])
    return rand_time(rng, d, h1 + m1 / 60, h2 + m2 / 60)

# ---------------------------------------------------------------------------
# shipping arithmetic (POL-SHIPPING, POL-EXPRESS, POL-DEEPAVALI-2026, courier backlog)
# ---------------------------------------------------------------------------
def is_dispatch_day(d):
    return d.weekday() < 6 and d not in DEEPAVALI

def dispatch_date(placed):
    d = placed.date(); t = placed.hour + placed.minute / 60
    cutoff = 14 if d.weekday() < 5 else 12
    if is_dispatch_day(d) and t < cutoff:
        return d
    d += timedelta(days=1)
    while not is_dispatch_day(d):
        d += timedelta(days=1)
    return d

def add_working_days(d, n):
    while n > 0:
        d += timedelta(days=1)
        if d.weekday() < 6 and d not in DEEPAVALI:
            n -= 1
    return d

def arrival_range(placed, state):
    dd = dispatch_date(placed)
    lo, hi = (3, 6) if state in EAST else (1, 3)
    extra = 1 if BACKLOG[0] <= dd <= BACKLOG[1] else 0
    return dd, add_working_days(dd, lo + extra), add_working_days(dd, hi + extra)

def express_ok(placed, area):
    d = placed.date()
    return bool(express_zone(area)) and d.weekday() < 6 and d not in DEEPAVALI and (placed.hour + placed.minute / 60) < 15

def ship_fee(after_discount, state, method, area, promo_free_west=False):
    if method == "pickup":
        return 0.0
    if method == "express":
        return 15.0 if express_zone(area) == "within_15km" else 25.0
    if state in EAST:
        return 0.0 if after_discount >= 250 else 14.0
    if promo_free_west:
        return 0.0
    return 0.0 if after_discount >= 150 else 7.0

# ---------------------------------------------------------------------------
# trips (customer hooks)
# ---------------------------------------------------------------------------
DESTS = [("Tokyo", 18), ("Osaka", 10), ("Kyoto", 5), ("Seoul", 20), ("Busan", 5), ("Sapporo", 9), ("Beijing", 4), ("Taipei", 3),
         ("Istanbul", 5), ("Cappadocia", 5), ("London", 4), ("Paris", 3), ("Zurich", 3), ("Harbin", 1.5)]
COLD_DESTS = [("Seoul", 30), ("Sapporo", 25), ("Beijing", 10), ("Cappadocia", 12), ("Zurich", 8), ("Harbin", 3)]
WHO_WITH = {"f": ["husband", "family (2 kids)", "parents", "best friends", "officemates", "sister", "solo", "boyfriend", "in-laws", "kids and husband", "my mum"],
            "m": ["wife", "family (2 kids)", "parents", "friends", "officemates", "girlfriend", "solo", "brother", "wife and kids", "my mum"]}
PURPOSE = ["first time seeing snow", "autumn leaves", "Christmas markets", "honeymoon", "a K-pop concert", "visiting a sibling studying there",
           "company incentive trip", "year-end family holiday", "parents' first overseas trip", "business trip", "friends' graduation",
           "food trip", "a ski resort day trip", "an umrah-and-Turkey tour", "anniversary trip"]

def trip_for(rng, d, cold=False, gender="f"):
    dest = wchoice(rng, COLD_DESTS if cold else DESTS)
    flight = d + timedelta(days=rng.randint(4, 30) if week_of(d) <= 4 else rng.randint(3, 21))
    if dest in ("Istanbul", "Cappadocia") and rng.random() < 0.45:
        purpose = "an umrah-and-Turkey tour"
    else:
        purpose = rng.choice([p for p in PURPOSE if p != "an umrah-and-Turkey tour"])
    if dest == "Taipei":
        purpose = rng.choice(["food trip", "year-end family holiday", "friends' graduation"])
    return {"destination": dest, "flight_date": flight.isoformat(), "month": flight.strftime("%B") if flight.month != 11 else "late November",
            "with": rng.choice(WHO_WITH[gender]), "purpose": purpose, "first_winter_trip": rng.random() < 0.55}

# ---------------------------------------------------------------------------
# topics: (category, label key, weekly counts W1..W6, base preventable probability)
# ---------------------------------------------------------------------------
TOPICS = {
    "colour_swap":    ("option",     "option:duo_colour",       [22, 24, 28, 26, 22, 22], 0.85),
    "fit_swap":       ("option",     "option:legs_fit",         [8, 12, 16, 20, 20, 22],  0.85),
    "warmth_swap":    ("option",     "option:layer_warmth",     [6, 8, 24, 26, 24, 26],   0.80),
    "warmth_advice":  ("info",       "info:warmth_guide",       [16, 18, 22, 24, 24, 26], 0.65),
    "size_advice":    ("info",       "info:size_guide",         [16, 16, 18, 20, 20, 22], 0.70),
    "delivery_flight":("info",       "faq:delivery_timing",     [6, 8, 10, 14, 20, 28],   0.70),
    "order_status":   ("none",       "none:order_status",       [8, 10, 12, 20, 18, 22],  0.0),
    "cancel_change":  ("policy_gap", "policy_gap:cancel_change",[4, 5, 6, 9, 10, 12],     0.0),
    "exchange":       ("policy",     "faq:exchange",            [6, 7, 8, 8, 9, 10],      0.55),
    "material_care":  ("info",       "info:material",           [8, 8, 8, 8, 8, 8],       0.65),
    "jacket_specs":   ("info",       "info:jacket_specs",       [4, 4, 5, 6, 6, 7],       0.60),
    "demand_gap":     ("demand_gap", "demand_gap:*",            [5, 6, 7, 8, 12, 14],     0.0),
    "findability":    ("findability","findability:*",           [4, 4, 5, 5, 5, 5],       0.70),
    "bundle_request": ("bundle",     "bundle:family_pack",      [2, 3, 4, 5, 6, 6],       0.55),
    "promo":          ("none",       "none:promo",              [0, 0, 0, 10, 4, 12],     0.0),
    "payment_issue":  ("none",       "none:payment_issue",      [2, 2, 3, 6, 3, 5],       0.0),
    "restock":        ("none",       "none:restock",            [3, 3, 4, 5, 4, 5],       0.0),
    "hand_warmers":   ("info",       "faq:hand_warmers",        [2, 2, 2, 3, 3, 3],       0.70),
    "group_order":    ("none",       "none:group_order",        [1, 2, 2, 2, 3, 3],       0.0),
    "misc":           ("none",       "none:misc",               [3, 3, 3, 3, 3, 3],       0.0),
}

def dayweight(topic, d):
    w = [1.0, 0.95, 0.95, 1.0, 1.05, 1.2, 1.15][d.weekday()]
    if topic in ("warmth_swap",) and in_range(d, "2026-11-04", "2026-11-10"):
        w *= 2.2
    if topic in ("warmth_advice", "size_advice", "colour_swap", "fit_swap") and in_range(d, "2026-11-04", "2026-11-08"):
        w *= 1.3
    if topic == "promo":
        if in_range(d, "2026-11-10", "2026-11-14"): return 3.0 * w
        if in_range(d, "2026-11-26", "2026-11-29"): return 3.0 * w
        return 0.15 * w if week_of(d) in (4, 5, 6) else 0
    if topic == "payment_issue" and (in_range(d, "2026-11-11", "2026-11-13") or in_range(d, "2026-11-27", "2026-11-29")):
        w *= 2.5
    if topic == "order_status" and in_range(d, "2026-11-14", "2026-11-21"):
        w *= 1.8
    if topic == "delivery_flight" and week_of(d) == 6:
        w *= 1.0 + 0.15 * d.weekday()
    if topic == "restock":
        pass
    if in_range(d, "2026-11-11", "2026-11-13") or in_range(d, "2026-11-27", "2026-11-29"):
        w *= 1.4
    if in_range(d, "2026-10-25", "2026-10-26") or in_range(d, "2026-11-25", "2026-11-26"):
        w *= 1.15
    return w

def spread_over_week(rng, n, days, weight_fn):
    ws = [max(0.0, weight_fn(d)) for d in days]
    if sum(ws) == 0:
        ws = [1.0] * len(days)
    tot = sum(ws); raw = [n * w / tot for w in ws]
    alloc = [int(math.floor(x)) for x in raw]
    rem = n - sum(alloc)
    order = sorted([i for i in range(len(days)) if ws[i] > 0], key=lambda i: (raw[i] - alloc[i]) + rng.random() * 0.3, reverse=True)
    for i in order[:rem]:
        alloc[i] += 1
    out = []
    for d, k in zip(days, alloc):
        out += [d] * k
    return out

TONES = ["polite", "casual", "chatty", "in a hurry", "slightly impatient", "unsure / indecisive", "friendly with emojis", "matter-of-fact", "excited about the trip", "very brief", "anxious about the cold"]
OPENINGS = ["jumps straight into the question", "starts with 'Hi'", "starts with 'Hello'", "starts with 'Salam' or 'Assalamualaikum'",
            "starts with 'Hi sis' or 'Hi dear'", "starts with 'Hello boss' or 'Hi admin'", "starts with 'Good morning/afternoon/evening'",
            "starts with 'hihi' or 'hii'", "sends a few short bubbles in a row", "starts by saying where and when they're travelling"]
TYPO = ["none", "light", "light", "heavy (shortforms, no punctuation)"]

def pick_opening(rng, cust):
    o = rng.choice(OPENINGS)
    while "Salam" in o and cust["group"] != "malay":
        o = rng.choice(OPENINGS)
    if cust["group"] == "malay" and cust["style"].startswith("bm") and rng.random() < 0.25:
        o = "starts with 'Salam' or 'Assalamualaikum'"
    return o

ENTRY_FACTOR = {"website_chat_widget": 1.0, "website_whatsapp_button": 1.0, "marketplace_product_page": 0.9, "instagram": 0.55, "whatsapp_direct": 0.6}
ORDERED = ("ordered", "ordered_with_swap", "ordered_default", "ordered_other", "ordered_express", "ordered_pickup")

# ---------------------------------------------------------------------------
# per-topic briefs
# ---------------------------------------------------------------------------
DUO_TARGETS = [(("grey", "beige"), 30), (("grey", "black"), 22), (("black", "beige"), 12), (("black", "black"), 8), (("beige", "beige"), 8),
               (("navy", "grey"), 8), (("white", "grey"), 6), (("black", "white"), 6)]
DUO_REASONS = {"beige": ["wants one beige to wear under a white or light blouse (grey shows through)", "thinks beige looks nicer in photos", "beige is less 'uncle' than grey"],
               "black": ["wants one black to match black outfits", "black doesn't show stains", "his-and-hers: one black for the husband"],
               "navy": ["navy for the husband, grey for herself", "school-colour navy for her teenage son"],
               "white": ["white to wear under a white shirt for a wedding photoshoot"],
               "both": ["doesn't like grey at all", "already has a grey one from last year", "buying one each for two people so they don't mix them up"]}

def staff_policy(staff, topic, rng):
    """How staff handle in-bundle changes TODAY (no option on the page). Varies by person: this inconsistency is part of the story."""
    if topic == "colour_swap":
        return {"aiman": "notes_ok", "joanne": "notes_ok", "kavitha": wchoice(rng, [("singles_only", 60), ("notes_ok", 40)])}[staff]
    if topic == "fit_swap":
        return {"aiman": "notes_ok", "joanne": "notes_ok", "kavitha": wchoice(rng, [("singles_only", 50), ("notes_ok", 50)])}[staff]
    return {"aiman": "top_up_link", "joanne": "top_up_link", "kavitha": wchoice(rng, [("singles_only", 55), ("top_up_link", 45)])}[staff]

def stock_ok(pid, d, size=None, colour=None, grade=None):
    st = PROD[pid].get("stock", {})
    for tok in st.get("unavailable_tokens", []):
        parts = dict(x.split(":") for x in tok.split("+"))
        frm = D(st.get("unavailable_from", {}).get(tok, "2000-01-01"))
        rs = st.get("restock", {}).get(tok)
        if d < frm or (rs and d >= D(rs)):
            continue
        if all((k == "size" and v == size) or (k == "colour" and v == colour) or (k == "grade" and v == grade) for k, v in parts.items()):
            return False
    return True

def sub_colour_swap(rng, d, cust, ex):
    tgt = wchoice(rng, DUO_TARGETS)
    size, between = top_size(cust["body"]["weight_kg"])
    if size == "not_available":
        size = "XXL"
    non_grey = [c for c in tgt if c != "grey"]
    reason = rng.choice(DUO_REASONS["both"] if (len(non_grey) == 2) else DUO_REASONS[non_grey[0]] if non_grey else DUO_REASONS["both"])
    beige_out = "beige" in tgt and not stock_ok("W01", d, size=size, colour="beige")
    ex.update({"swaps": [{"slot": "top_1", "from": "grey", "to": tgt[0]}, {"slot": "top_2", "from": "grey", "to": tgt[1]}], "size": size})
    facts = f"Thermal Duo B01 is RM89 for 2 Warm tops in grey only; the page has no colour choice. Singles W01 Warm are RM49 each (RM98 for two). Customer size {size}."
    if beige_out:
        facts += f" Beige W01 in size {size} is SOLD OUT since 6 Nov (restock about 10 Dec), so beige can't be packed."
        ex["stock_blocked"] = "beige " + size
    txt = f"Wants the Thermal Duo but in {COL[tgt[0]]} + {COL[tgt[1]]} instead of grey + grey ({reason})."
    return "duo_" + "_".join(tgt), ["B01"], txt, facts

def sub_fit_swap(rng, d, cust, ex):
    v = wchoice(rng, [("footless", 33), ("stirrup", 18), ("crew_socks", 24), ("knee_socks", 10), ("footless_crew", 15)])
    h = cust["body"]["height_cm"] if cust["gender"] == "f" else rng.randint(150, 168)
    w = cust["body"]["weight_kg"] if cust["gender"] == "f" else rng.randint(45, 70)
    size, note = leg_size(w, h, "footless" if "foot" in v or v == "stirrup" else "footed")
    if size == "not_available":
        size = "XL"
    reasons = {"footless": ["will wear with ankle boots and her own socks", f"is {h} cm and worried the footed ones pull at the heel", "finds footed leggings sweaty indoors", "wants to wear them to sleep in the hotel"],
               "stirrup": ["wants them not to ride up under jeans", "likes the stirrup style she saw in a creator's video"],
               "crew_socks": ["her boots rub above the ankle", "ankle socks slide down in boots", "wants mid-calf socks for a hiking day"],
               "knee_socks": ["will wear a long skirt/jubah and wants knee-high socks", "wants knee-high socks under a dress"],
               "footless_crew": ["will wear boots: wants footless leggings and crew socks instead"]}
    top_up = {"footless": 0, "stirrup": 0, "crew_socks": 4, "knee_socks": 10, "footless_crew": 4}[v]
    swaps = []
    if v in ("footless", "stirrup", "footless_crew"):
        swaps.append({"slot": "leggings", "from": "footed", "to": "stirrup" if v == "stirrup" else "footless"})
    if v in ("crew_socks", "footless_crew"):
        swaps += [{"slot": "socks_1", "from": "ankle", "to": "crew"}, {"slot": "socks_2", "from": "ankle", "to": "crew"}]
    if v == "knee_socks":
        swaps += [{"slot": "socks_1", "from": "ankle", "to": "knee"}, {"slot": "socks_2", "from": "ankle", "to": "knee"}]
    ex.update({"swaps": swaps, "size": size, "top_up_myr": top_up, "height_cm": h})
    facts = ("Legs Warm Set B02 RM69 = footed Warm leggings + 2 pairs ankle socks; the page has no style or sock choice. Footless/stirrup W04 cost the same as footed. "
             f"Crew socks W07 are RM17 vs ankle RM15 (+RM2 a pair); knee-high W08 RM20 (+RM5 a pair). Price difference for this change: RM{top_up}. Customer size {size}.")
    return "legs_" + v, ["B02"], f"Wants the Legs Warm Set but with {v.replace('_', ' ').replace('footless crew', 'footless leggings + crew socks')} ({rng.choice(reasons[v])}).", facts

def sub_warmth_swap(rng, d, cust, ex):
    v = wchoice(rng, [("both_warm", 25), ("warm_extra", 35), ("both_extra", 20), ("ultra", 20)])
    trip = trip_for(rng, d, cold=(v != "both_warm"), gender=cust["gender"])
    if v == "both_warm":
        trip["destination"] = rng.choice(["Tokyo", "Osaka", "Istanbul", "London", "Busan"])
    tgt = {"both_warm": ("warm", "warm"), "warm_extra": ("warm", "extra"), "both_extra": ("extra", "extra"), "ultra": ("ultra", "extra")}[v]
    top_up = (TOP_PRICE[tgt[0]] - TOP_PRICE["warm"]) + (TOP_PRICE[tgt[1]] - TOP_PRICE["light"])
    size, _ = top_size(cust["body"]["weight_kg"])
    if size == "not_available":
        size = "XXL"
    ex.update({"swaps": [{"slot": "top_warm", "from": "warm", "to": tgt[0]}, {"slot": "top_light", "from": "light", "to": tgt[1]}],
               "size": size, "trip": trip})
    if v != "ultra":
        ex["top_up_myr"] = money(top_up)
    g = GUIDE[trip["destination"]]
    facts = (f"Layer Duo B03 RM79 = Warm (0 to 10°C) + Light (10 to 15°C) tops; the page has no warmth choice. Single W01 prices: Light RM39, Warm RM49, Extra Warm RM65, Ultra RM79. "
             f"Destination guide ({trip['destination']}): typical {g['low']} to {g['high']}°C, suggested grade: {g['suggest']}. ")
    if v == "ultra":
        facts += "Ultra Warm is SOLD OUT (since 10 Oct, restock about 15 Jan 2027): it cannot be packed. Staff may suggest Extra Warm plus layering/a down jacket. Never promise it is 'enough' for a temperature."
        ex["stock_blocked"] = "ultra"
        txt = f"Going to {trip['destination']} ({trip['month']}); wants the Layer Duo upgraded to Ultra Warm because it will be very cold."
    else:
        facts += f"Price difference for this change: RM{money(top_up):.0f} (difference between the single-top prices). Ratings are guides, not guarantees (POL-WARMTH-RATING)."
        txt = f"Going to {trip['destination']} ({trip['month']}); wants the Layer Duo as {GRADE[tgt[0]]['label']} + {GRADE[tgt[1]]['label']} instead of Warm + Light."
    return "layer_" + v, ["B03"], txt, facts

def sub_warmth_advice(rng, d, cust, ex):
    trip = trip_for(rng, d, cold=rng.random() < 0.35, gender=cust["gender"])
    g = GUIDE[trip["destination"]]
    ask = wchoice(rng, [("which_grade", 40), ("what_to_pack", 25), ("is_light_enough", 15), ("layering", 12), ("ski_or_extreme", 8)])
    if trip["destination"] == "Harbin":
        ask = "ski_or_extreme"
    if ask == "ski_or_extreme" and trip["destination"] not in ("Harbin",):
        trip["purpose"] = "a ski resort day trip"
    ex.update({"trip": trip, "ask": ask})
    facts = (f"Destination guide ({trip['destination']}): typical Dec–Jan {g['low']} to {g['high']}°C, suggested: {g['suggest']}" + (f" + {g['with']}" if g.get("with") else "") +
             ". Grades: Light 10 to 15°C, Warm 0 to 10°C, Extra Warm -5 to 0°C (Ultra sold out until 15 Jan). Ratings are guides for walking outdoors under a jacket, not guarantees; skiing, snow play and below -10°C need specialist gear the shop doesn't sell.")
    q = {"which_grade": "which warmth grade to buy", "what_to_pack": "what they actually need to buy for the trip (first winter trip)", "is_light_enough": "whether Light is enough (it's cheaper)",
         "layering": "how to layer thermals with a jacket and whether they'll be too hot indoors", "ski_or_extreme": "whether the thermals are enough for skiing or extreme cold"}[ask]
    prods = ["W01"] if ask != "what_to_pack" else ["B04"]
    return f"{trip['destination'].lower()}_{ask}", prods, f"Travelling to {trip['destination']} ({trip['month']}, {trip['purpose']}, with {trip['with']}); asks {q}.", facts

def sub_size_advice(rng, d, cust, ex):
    prod = wchoice(rng, [("B01", 16), ("W01", 14), ("B03", 10), ("B02", 18), ("W04", 14), ("W05", 10), ("W14", 12), ("B04", 6)])
    if prod == "W05" and cust["gender"] == "f":
        ex["buying_for"] = rng.choice(["husband", "father", "son"])
    if prod in ("B02", "W04") and cust["gender"] == "m":
        ex["buying_for"] = rng.choice(["wife", "mother", "daughter"])
    body = dict(cust["body"])
    if ex.get("buying_for") in ("husband", "father", "son"):
        body = body_for(rng, "m")
    if ex.get("buying_for") in ("wife", "mother", "daughter"):
        body = body_for(rng, "f")
    info = wchoice(rng, [("height_weight", 65), ("usual_size", 20), ("measurements", 15)])
    h, w = body["height_cm"], body["weight_kg"]
    note = None
    if prod in ("B02", "W04", "B04"):
        size, note = leg_size(w, h, "footed")
        chart = "leggings_women"
    elif prod == "W05":
        size = johns_size(w); chart = "long_johns_men"
    elif prod == "W14":
        fleece = rng.random() < 0.4
        base, _ = top_size(w)
        order = [s for s, _, _ in TOPS]
        size = base if not fleece or base in ("not_available", "XXL") else order[order.index(base) + 1]
        if size == "XS":
            size = "S"
        ex["fleece_underneath"] = fleece
        chart = "tops_unisex"
    else:
        size, between = top_size(w); chart = "tops_unisex"
        ex["between_sizes"] = between
    ex.update({"height_cm": h, "weight_kg": w, "info_given": info, "correct_size": size, "size_note": note, "size_chart": chart})
    desc = {"height_weight": f"{h} cm, {w} kg", "usual_size": f"usually wears size {size if size != 'not_available' else 'XXL'} at Uniqlo-type shops ({h} cm, {w} kg if asked)",
            "measurements": f"{h} cm, {w} kg, gives a rough waist/chest if asked"}[info]
    facts = f"Correct size from the size chart and the product's size rule: {size}" + (f" ({note.replace('_', ' ')})" if note else "") + f". Chart: {chart}. Thermals are cut snug on purpose."
    who = f" for their {ex['buying_for']}" if ex.get("buying_for") else ""
    return f"{prod}_{info}", [prod], f"Asks which size of the {PNAME[prod]} to get{who} ({desc}).", facts

def sub_delivery_flight(rng, d, cust, ex, start):
    trip = trip_for(rng, d, gender=cust["gender"])
    area = cust["area"]
    already = rng.random() < 0.25
    days_to_flight = rng.choice([1, 2, 2, 3, 3, 4, 4, 5, 6, 7, 8, 10]) if not already else rng.choice([2, 3, 4, 5, 6])
    flight = d + timedelta(days=days_to_flight)
    trip["flight_date"] = flight.isoformat()
    placed = start + timedelta(minutes=30)
    dd, lo, hi = arrival_range(placed, area["state"])
    need_by = flight - timedelta(days=1)
    exp = express_ok(placed, area)
    if hi <= need_by:
        verdict = "safe"
    elif lo <= need_by:
        verdict = "tight"
    else:
        verdict = "too_late"
    ex.update({"trip": trip, "state": area["state"], "town": area["town"], "already_ordered": already, "verdict": verdict,
               "express_zone": express_zone(area), "express_possible_today": exp})
    facts = (f"Customer in {area['town']}, {area['state']}. Flight {flight.strftime('%a %d %b')}. If they pay now ({placed.strftime('%a %H:%M')}), standard shipping is dispatched {dd.strftime('%a %d %b')} "
             f"and usually arrives {lo.strftime('%a %d %b')}–{hi.strftime('%a %d %b')} (working days; not guaranteed). Verdict: {verdict}. ")
    if express_zone(area):
        facts += f"Klang Valley: same-day express ({'possible today if paid by 3pm' if exp else 'not possible today (after 3pm, Sunday or holiday)'}; RM{15 if express_zone(area) == 'within_15km' else 25}) or free self-pickup in Puchong Mon–Sat 11am–7pm. "
    elif area["state"] in EAST:
        facts += "East Malaysia: no express; 3–6 working days after dispatch. "
    if in_range(d, "2026-11-08", "2026-11-09") or in_range(d, "2026-11-01", "2026-11-07"):
        facts += "No dispatch on 8–9 Nov (Deepavali). "
    if BACKLOG[0] <= dd <= BACKLOG[1]:
        facts += "Courier backlog after 11.11: deliveries about 1 day slower. "
    if already:
        facts = "ALREADY ORDERED (see order). " + facts
    txt = (f"Already ordered; flying to {trip['destination']} on {flight.strftime('%a %d %b')} and worried the parcel won't arrive in time." if already else
           f"Flying to {trip['destination']} on {flight.strftime('%a %d %b')}; asks if an order placed now will arrive before the flight.")
    return ("flight_already_ordered_" if already else "flight_") + verdict, [], txt, facts

def sub_order_status(rng, d, cust, ex):
    v = wchoice(rng, [("where_is_parcel", 55), ("tracking_not_moving", 25), ("marketplace_order", 20)])
    ex["state"] = cust["area"]["state"]
    return v, [], {"where_is_parcel": "Asks where their parcel is and for the tracking number.",
                   "tracking_not_moving": "Tracking hasn't moved for 2 days; asks what's going on.",
                   "marketplace_order": "Ordered on the marketplace store; asks why it hasn't shipped yet."}[v], "Look up the linked order: dispatch and courier status follow POL-SHIPPING (courier backlog 14–20 Nov)."

CANCEL_SUBS = [("trip_cancelled", 26), ("wont_arrive_in_time", 24), ("wrong_size_before_dispatch", 18), ("ordered_twice", 10), ("changed_mind_colour", 12), ("change_address", 10)]
CANCEL_VARIANT = {"A": "cancels and gives a full refund because it hasn't been dispatched", "B": "offers store credit only, not a refund",
                  "C": "says paid orders can't be cancelled or changed; the customer can exchange after receiving it", "D": "says they need to check with the boss (Joanne) and gets back later with a decision"}

def sub_cancel_change(rng, d, cust, ex, staff):
    v = wchoice(rng, CANCEL_SUBS)
    var = {"aiman": wchoice(rng, [("A", 40), ("C", 25), ("D", 35)]), "kavitha": wchoice(rng, [("B", 45), ("C", 35), ("D", 20)]),
           "joanne": wchoice(rng, [("A", 55), ("B", 45)])}[staff]
    if v in ("change_address",):
        var = "A" if staff != "kavitha" else wchoice(rng, [("A", 50), ("D", 50)])
    ex.update({"staff_variant": var, "change_kind": v})
    txt = {"trip_cancelled": "Their trip got cancelled/postponed; paid yesterday and wants to cancel the order and get a refund.",
           "wont_arrive_in_time": "Realised the parcel won't arrive before their flight; wants to cancel (or switch to pickup/express).",
           "wrong_size_before_dispatch": "Paid for the wrong size by mistake; wants to change it before it ships.",
           "ordered_twice": "Accidentally placed the same order twice; wants one cancelled and refunded.",
           "changed_mind_colour": "Just paid but wants a different colour instead.",
           "change_address": "Just paid but put the wrong delivery address; wants to change it."}[v]
    facts = f"There is NO written policy on cancelling or changing paid orders. Staff answer case by case. In this thread staff {CANCEL_VARIANT[var]}."
    return v, [], txt, facts

def sub_exchange(rng, d, cust, ex):
    v = wchoice(rng, [("wrong_size", 28), ("footed_too_tight", 20), ("colour_packed_wrong", 16), ("not_warm_enough_after_trip", 12), ("itchy_wool", 10), ("pre_purchase_policy", 14)])
    prod = {"wrong_size": rng.choice(["W01", "B01", "W04", "W14"]), "footed_too_tight": "B02", "colour_packed_wrong": "B01",
            "not_warm_enough_after_trip": rng.choice(["B03", "W01"]), "itchy_wool": rng.choice(["W06", "W01"]), "pre_purchase_policy": None}[v]
    ex["exchange_kind"] = v
    facts = "POL-EXCHANGE: size/colour exchange within 7 days of delivery if unworn, unwashed, tags on; customer pays return postage; replacement sent free once; no refunds for change of mind. POL-DEFECTIVE: shop's error -> shop pays postage both ways."
    pn = PNAME.get(prod, "item")
    txt = {"wrong_size": f"Received the {pn} but the size is wrong for them (too tight/too loose); wants to exchange.",
           "footed_too_tight": "Received the Legs Warm Set; the footed leggings pull at the heel / feel short for their height; asks to exchange for footless.",
           "colour_packed_wrong": "Asked in the order notes for mixed colours in the Thermal Duo, but received grey + grey; unhappy.",
           "not_warm_enough_after_trip": "Back from their trip; says the Light top wasn't warm enough and wants to return or exchange it (it has been worn).",
           "itchy_wool": f"Says the {pn} feels itchy; asks if they can exchange.",
           "pre_purchase_policy": "Before buying, asks what happens if the size doesn't fit or it's not warm enough: exchange or refund?"}[v]
    if v == "colour_packed_wrong":
        facts += " This was the shop's packing error (order notes missed), so POL-DEFECTIVE applies: shop covers postage and sends the right colour."
    if v == "not_warm_enough_after_trip":
        facts += " Worn items can't be exchanged under POL-EXCHANGE."
    return v, [prod] if prod else [], txt, facts

def sub_material(rng, d, cust, ex):
    v = wchoice(rng, [("wool_itch", 22), ("washing", 18), ("bulky_under_jeans", 15), ("hot_indoors", 15), ("see_through_white", 10), ("fabric_composition", 12), ("smell_after_days", 8)])
    prod = {"wool_itch": rng.choice(["W01", "W06"]), "washing": rng.choice(["W01", "W04", "W14"]), "bulky_under_jeans": "W04", "hot_indoors": "W01",
            "see_through_white": "W01", "fabric_composition": rng.choice(["W01", "W04", "W03"]), "smell_after_days": "W01"}[v]
    q = {"wool_itch": "whether it has wool and if it's itchy (sensitive skin)", "washing": "how to wash it and whether it can go in a dryer", "bulky_under_jeans": "whether the leggings are bulky under jeans",
         "hot_indoors": "whether they'll be too hot indoors (trains, malls, hotels)", "see_through_white": "whether the white top is see-through", "fabric_composition": "what the fabric is",
         "smell_after_days": "whether they can wear it a few days without washing (luggage space)"}[v]
    return f"{prod}_{v}", [prod], f"Asks about the {PNAME[prod]}: {q}.", "Answer from catalog attributes (fabric, wool, care, indoor_note) and POL-CARE."

def sub_jacket(rng, d, cust, ex):
    v = wchoice(rng, [("waterproof_snow", 35), ("warm_enough_hokkaido", 25), ("packable_luggage", 15), ("fleece_vs_down", 15), ("ski_use", 10)])
    ex["jacket_ask"] = v
    q = {"waterproof_snow": "whether the down jacket is waterproof and OK for playing in snow", "warm_enough_hokkaido": "whether the down jacket is warm enough for Hokkaido in January",
         "packable_luggage": "how small it packs for hand luggage", "fleece_vs_down": "whether to buy the fleece or the down jacket", "ski_use": "whether they can ski in the down jacket"}[v]
    return v, ["W14" if v != "fleece_vs_down" else "W13"], f"Asks {q}.", "W14: water-repellent, NOT waterproof, wind-resistant, rated -5 to 0°C with a Warm thermal under it, not for skiing or snow play; packs into its pouch (420 g). W13 fleece: 0 to 10°C over a thermal, not water-resistant. Never promise 'waterproof' or 'enough'."

DEMAND = [("kids_thermals", 0), ("jacket_rental", 22), ("snow_boots", 18), ("waterproof_snow_pants", 14), ("plus_size_3xl", 10), ("ski_wear", 8), ("thermal_inner_hijab", 6)]

def sub_demand(rng, d, cust, ex):
    w = week_of(d)
    opts = [(k, v) for k, v in DEMAND]
    opts[0] = ("kids_thermals", {1: 12, 2: 14, 3: 18, 4: 26, 5: 55, 6: 60}[w])
    v = wchoice(rng, opts)
    ex["demand_item"] = v
    txt = {"kids_thermals": f"Asks if they have thermals for kids (ages {rng.choice(['3 and 6', '5', '8 and 11', '2', '7'])}) for a family trip.",
           "jacket_rental": "Asks if they rent winter jackets instead of selling them (only going once).", "snow_boots": "Asks if they sell snow boots.",
           "waterproof_snow_pants": "Asks for waterproof snow pants for kids/adults.", "plus_size_3xl": "Asks if thermals come in 3XL or 4XL.",
           "ski_wear": "Asks for a ski jacket and ski pants.", "thermal_inner_hijab": "Asks for a thermal inner/anak tudung for wearing under a hijab in the cold."}[v]
    return v, [], txt, "The shop does NOT sell this (catalog). Staff say so; they may suggest the closest item if one genuinely fits."

def sub_findability(rng, d, cust, ex):
    v = wchoice(rng, [("long_top", 50), ("mens_long_johns", 30), ("hand_warmers", 20)])
    ex["findability_item"] = v
    txt = {"long_top": "Asks if there's a longer thermal top that covers the hips (for wearing with a jubah/long cardigan); couldn't find one.",
           "mens_long_johns": "Asks if there are thermal bottoms for men; only saw women's leggings.",
           "hand_warmers": "Asks if they sell heat packs / hand warmers."}[v]
    pid = {"long_top": "W03", "mens_long_johns": "W05", "hand_warmers": "W12"}[v]
    return v, [pid], txt, f"The shop DOES sell this: {PNAME[pid]} ({pid}), listed under '{PROD[pid]['category']}'. Staff send the link."

def sub_bundle_request(rng, d, cust, ex):
    v = wchoice(rng, [("couple_set", 40), ("family_set", 35), ("duo_plus_legs", 25)])
    ex["bundle_kind"] = v
    txt = {"couple_set": "Asks if there's a couple set (his and hers thermals + leggings/long johns) with a discount.",
           "family_set": "Family of four travelling; asks for a family package price for tops and bottoms for everyone.",
           "duo_plus_legs": "Wants a Thermal Duo + Legs Warm Set together; asks if there's a combo price."}[v]
    return v, ["B01", "B02"], txt, "No such bundle exists. Group discount (5%) only from 20 items (POL-GROUP-ORDERS). Staff can't invent a discount."

def sub_promo(rng, d, cust, ex):
    if d <= date(2026, 11, 16):
        v = wchoice(rng, [("code_min_spend", 35), ("code_not_stacking", 25), ("free_shipping_promo", 20), ("missed_sale", 20)])
    else:
        v = wchoice(rng, [("bf_only_bundles", 45), ("bf_marketplace_price_differs", 30), ("bf_start_when", 25)])
    ex["promo"] = v
    txt = {"code_min_spend": "KABUS11 says not valid at checkout (their cart is under RM100).", "code_not_stacking": "Wants to use KABUS11 together with another code.",
           "free_shipping_promo": "Asks if free shipping applies during 11.11 to Sabah/Sarawak.", "missed_sale": "Missed 11.11 by a few hours; asks if the code still works.",
           "bf_only_bundles": "Asks if the Black Friday 15% applies to single items too.", "bf_marketplace_price_differs": "Says the marketplace price is different from the website price during Black Friday.",
           "bf_start_when": "Asks when the Black Friday sale starts and if they should wait to buy."}[v]
    return v, [], txt, "PROMO-1111: KABUS11, 11% off, min RM100, 11–13 Nov, free West Malaysia shipping; not combinable. PROMO-BF-2026: 15% off bundles B01–B04 only, 27–30 Nov, automatic, website only."

def sub_payment(rng, d, cust, ex):
    v = wchoice(rng, [("fpx_deducted_no_order", 45), ("pay_later_rejected", 25), ("double_charged", 30)])
    ex["payment_problem"] = v
    return v, [], {"fpx_deducted_no_order": "FPX payment failed but money was deducted; no order confirmation.", "pay_later_rejected": "Pay-later instalments were declined; asks what to do.",
                   "double_charged": "Charged twice for one order."}[v], "Failed FPX payments are usually auto-reversed by the bank in 1–7 working days; staff check the order list."

def sub_restock(rng, d, cust, ex):
    opts = [("ultra_warm", 40), ("beige_xl_leggings", 15)]
    if d >= date(2026, 11, 6):
        opts.append(("beige_top_m_l", 45))
    if d >= date(2026, 11, 20):
        opts.append(("olive_down_s", 30))
    v = wchoice(rng, opts)
    ex["restock_item"] = v
    txt = {"ultra_warm": "Asks when the Ultra Warm thermal top is back in stock.", "beige_xl_leggings": "Wants beige fleece-lined leggings in XL (shows sold out).",
           "beige_top_m_l": "Wants the beige thermal crew top in M or L (sold out).", "olive_down_s": "Wants the olive down jacket in S (sold out)."}[v]
    facts = {"ultra_warm": "Ultra Warm sold out since 10 Oct; restock about 15 Jan 2027.", "beige_xl_leggings": "Beige W04 XL unavailable; no restock date.",
             "beige_top_m_l": "Beige W01 M/L sold out since 6 Nov; restock about 10 Dec.", "olive_down_s": "Olive W14 S sold out since 20 Nov; no restock date."}[v]
    return v, [{"ultra_warm": "W01", "beige_xl_leggings": "W04", "beige_top_m_l": "W01", "olive_down_s": "W14"}[v]], txt, facts

def sub_hand_warmers(rng, d, cust, ex):
    v = wchoice(rng, [("allowed_on_plane", 60), ("how_long_last", 25), ("reusable", 15)])
    return v, ["W12"], {"allowed_on_plane": "Asks if the hand warmers can be brought on the plane.", "how_long_last": "Asks how long one hand warmer lasts.",
                        "reusable": "Asks if the hand warmers are reusable."}[v], "POL-HAND-WARMERS: air-activated iron powder; airline rules differ; shop can't confirm any airline's rules. Lasts up to 8 hours; single use."

def sub_group(rng, d, cust, ex):
    v = wchoice(rng, [("company_trip", 40), ("tour_group", 30), ("family_reunion", 30)])
    n = rng.choice([18, 22, 25, 30, 40])
    ex.update({"group_kind": v, "group_items": n})
    return v, [], f"Asks about buying about {n} items for a {v.replace('_', ' ')} and whether there's a discount/company invoice.", "POL-GROUP-ORDERS: 20+ items in one order: 5% off and company invoice via WhatsApp; 3 working days to pack. No e-invoice yet."

def sub_misc(rng, d, cust, ex):
    v = wchoice(rng, [("thank_you_after_trip", 40), ("creator_collab", 20), ("hello_only", 20), ("reseller_dropship", 20)])
    return v, [], {"thank_you_after_trip": "Back from the trip; says the thermals kept them warm and sends a photo from the trip.", "creator_collab": "A travel micro-creator asks for a collab/free items.",
                   "hello_only": "Says hi and asks a vague question, then disappears.", "reseller_dropship": "Asks if they can resell/dropship Kabus products."}[v], ""

# secondary asks that combine naturally
SECONDARY = {
    "colour_swap": [("size_advice", 45), ("delivery_flight", 25), ("promo", 15), ("material_care", 15)],
    "fit_swap": [("size_advice", 55), ("delivery_flight", 25), ("material_care", 20)],
    "warmth_swap": [("delivery_flight", 40), ("warmth_advice", 35), ("size_advice", 25)],
    "warmth_advice": [("size_advice", 40), ("delivery_flight", 35), ("jacket_specs", 25)],
    "size_advice": [("material_care", 40), ("delivery_flight", 35), ("exchange", 25)],
    "bundle_request": [("demand_gap", 60), ("size_advice", 40)],
}
SECONDARY_RATE = {"colour_swap": 0.22, "fit_swap": 0.25, "warmth_swap": 0.3, "warmth_advice": 0.25, "size_advice": 0.15, "bundle_request": 0.45}

POST_PURCHASE = {"order_status", "cancel_change", "payment_issue"}

def outcome_for(rng, topic, sub, ex, pol):
    if topic == "colour_swap":
        if ex.get("stock_blocked"):
            return wchoice(rng, [(("ordered_with_swap", "chose_another_colour"), 40), (("no_order", "wanted_colour_sold_out"), 35), (("undecided", "will_wait_restock"), 25)])
        if pol == "notes_ok":
            return wchoice(rng, [(("ordered_with_swap", "colours_via_order_notes"), 64), (("ordered_default", "kept_grey"), 8), (("undecided", "will_think"), 16), (("no_order", "other_reason"), 12)])
        return wchoice(rng, [(("no_order", "bundle_colours_fixed"), 45), (("ordered_other", "bought_singles_full_price"), 25), (("ordered_default", "kept_grey"), 18), (("undecided", "will_think"), 12)])
    if topic == "fit_swap":
        if pol == "notes_ok":
            return wchoice(rng, [(("ordered_with_swap", "change_via_notes_and_top_up"), 60), (("undecided", "will_think"), 20), (("no_order", "too_troublesome"), 10), (("ordered_other", "bought_separately"), 10)])
        return wchoice(rng, [(("no_order", "set_contents_fixed"), 40), (("ordered_other", "bought_separately"), 30), (("ordered_default", "kept_footed"), 15), (("undecided", "will_think"), 15)])
    if topic == "warmth_swap":
        if ex.get("stock_blocked"):
            return wchoice(rng, [(("ordered_with_swap", "took_extra_warm_instead"), 40), (("no_order", "wanted_ultra"), 35), (("undecided", "will_think"), 25)])
        if pol == "top_up_link":
            return wchoice(rng, [(("ordered_with_swap", "paid_top_up_link"), 58), (("undecided", "will_think"), 22), (("no_order", "too_troublesome"), 10), (("ordered_other", "bought_singles"), 10)])
        return wchoice(rng, [(("ordered_other", "bought_singles_full_price"), 40), (("no_order", "set_contents_fixed"), 30), (("undecided", "will_think"), 30)])
    if topic == "warmth_advice":
        if ex.get("ask") == "ski_or_extreme":
            return wchoice(rng, [(("no_order", "needs_specialist_gear"), 60), (("ordered", "bought_base_layers_anyway"), 40)])
        return wchoice(rng, [(("ordered", "advice_clear"), 55), (("undecided", "will_think"), 30), (("no_order", "unsure_which"), 15)])
    if topic == "size_advice":
        if ex.get("correct_size") == "not_available":
            return ("no_order", "size_not_available")
        return wchoice(rng, [(("ordered", "size_clear"), 60), (("undecided", "will_think"), 25), (("no_order", "unsure_of_fit"), 15)])
    if topic == "delivery_flight":
        if ex.get("already_ordered"):
            return ("post_purchase", "worried_about_arrival")
        v = ex["verdict"]
        if v == "safe":
            return wchoice(rng, [(("ordered", "arrives_in_time"), 78), (("undecided", "will_think"), 22)])
        if ex.get("express_zone"):
            if ex.get("express_possible_today"):
                return wchoice(rng, [(("ordered_express", "same_day_express"), 55), (("ordered_pickup", "self_pickup"), 25), (("undecided", "will_think"), 20)])
            return wchoice(rng, [(("ordered_pickup", "self_pickup"), 45), (("ordered", "risked_standard"), 20), (("no_order", "too_late"), 35)])
        if v == "tight":
            return wchoice(rng, [(("ordered", "risked_standard"), 45), (("no_order", "too_risky"), 35), (("undecided", "will_think"), 20)])
        return ("no_order", "too_late")
    if topic in POST_PURCHASE or topic == "exchange" and sub != "pre_purchase_policy":
        return ("post_purchase", sub)
    if topic == "exchange":
        return wchoice(rng, [(("ordered", "reassured"), 55), (("undecided", "will_think"), 45)])
    if topic in ("material_care", "jacket_specs", "hand_warmers"):
        if topic == "jacket_specs" and ex.get("jacket_ask") in ("ski_use",):
            return wchoice(rng, [(("no_order", "needs_ski_gear"), 70), (("undecided", "will_think"), 30)])
        return wchoice(rng, [(("ordered", "info_ok"), 50), (("undecided", "will_think"), 35), (("no_order", "not_convinced"), 15)])
    if topic == "demand_gap":
        return wchoice(rng, [(("no_order", "not_sold"), 75), (("ordered_other", "bought_adult_items_only"), 25)]) if ex.get("demand_item") == "kids_thermals" else ("no_order", "not_sold")
    if topic == "findability":
        return wchoice(rng, [(("ordered", "found_it_via_link"), 65), (("undecided", "will_think"), 35)])
    if topic == "bundle_request":
        return wchoice(rng, [(("ordered_other", "bought_items_separately"), 35), (("undecided", "will_think"), 35), (("no_order", "no_discount"), 30)])
    if topic == "promo":
        return wchoice(rng, [(("ordered", sub), 70), (("undecided", "will_think"), 30)])
    if topic == "restock":
        return wchoice(rng, [(("no_order", "out_of_stock"), 50), (("ordered_other", "other_colour_or_size"), 30), (("undecided", "wait_restock"), 20)])
    if topic == "group_order":
        return wchoice(rng, [(("ordered", "whatsapp_group_order"), 45), (("undecided", "will_check_with_group"), 55)])
    return ("n_a", sub)

IF_FIXED = {
    ("colour_swap", "no_order"): (0.7, "ordered_with_swap"), ("colour_swap", "undecided"): (0.55, "ordered_with_swap"), ("colour_swap", "ordered_other"): (0.9, "ordered_with_swap"),
    ("colour_swap", "ordered_default"): (0.6, "ordered_with_swap"),
    ("fit_swap", "no_order"): (0.65, "ordered_with_swap"), ("fit_swap", "undecided"): (0.5, "ordered_with_swap"), ("fit_swap", "ordered_other"): (0.85, "ordered_with_swap"),
    ("warmth_swap", "no_order"): (0.5, "ordered_with_swap"), ("warmth_swap", "undecided"): (0.5, "ordered_with_swap"), ("warmth_swap", "ordered_other"): (0.85, "ordered_with_swap"),
    ("warmth_advice", "undecided"): (0.4, "ordered"), ("warmth_advice", "no_order"): (0.3, "ordered"),
    ("size_advice", "undecided"): (0.5, "ordered"), ("size_advice", "no_order"): (0.4, "ordered"),
    ("delivery_flight", "undecided"): (0.35, "ordered"), ("delivery_flight", "no_order"): (0.2, "ordered_express"),
    ("material_care", "undecided"): (0.35, "ordered"), ("jacket_specs", "undecided"): (0.3, "ordered"), ("findability", "undecided"): (0.6, "ordered"),
    ("bundle_request", "undecided"): (0.4, "ordered_bundle"), ("bundle_request", "no_order"): (0.35, "ordered_bundle"), ("bundle_request", "ordered_other"): (0.8, "ordered_bundle"),
    ("hand_warmers", "undecided"): (0.3, "ordered"), ("exchange", "undecided"): (0.3, "ordered"),
}

def if_fixed(rng, topic, outcome):
    t = IF_FIXED.get((topic, outcome))
    if not t:
        return None
    p, o = t
    return {"outcome": o if rng.random() < p else outcome, "reason": "fix_live"}

SUBS = {"colour_swap": sub_colour_swap, "fit_swap": sub_fit_swap, "warmth_swap": sub_warmth_swap, "warmth_advice": sub_warmth_advice,
        "size_advice": sub_size_advice, "order_status": sub_order_status, "exchange": sub_exchange, "material_care": sub_material,
        "jacket_specs": sub_jacket, "demand_gap": sub_demand, "findability": sub_findability, "bundle_request": sub_bundle_request,
        "promo": sub_promo, "payment_issue": sub_payment, "restock": sub_restock, "hand_warmers": sub_hand_warmers, "group_order": sub_group, "misc": sub_misc}

def make_sub(rng, topic, d, cust, ex, start, staff):
    if topic == "delivery_flight":
        return sub_delivery_flight(rng, d, cust, ex, start)
    if topic == "cancel_change":
        return sub_cancel_change(rng, d, cust, ex, staff)
    return SUBS[topic](rng, d, cust, ex)

# preventable keys per (topic, sub)
def label_key(topic, sub, ex):
    cat, key, _, prev = TOPICS[topic]
    if topic == "warmth_swap" and ex.get("stock_blocked") == "ultra":
        return "option", "blocked:ultra_warm", 0.0
    if topic == "colour_swap" and ex.get("stock_blocked"):
        return "option", "option:duo_colour", prev * 0.5
    if key.endswith(":*"):
        item = ex.get("demand_item") or ex.get("findability_item")
        return cat, key[:-1] + item, prev
    if topic == "exchange":
        k = ex.get("exchange_kind")
        if k == "footed_too_tight":
            return "option", "option:legs_fit", 0.7
        if k == "colour_packed_wrong":
            return "option", "option:duo_colour", 0.8
        if k == "wrong_size":
            return "info", "info:size_guide", 0.6
        if k == "not_warm_enough_after_trip":
            return "info", "info:warmth_guide", 0.5
        if k == "itchy_wool":
            return "info", "info:material", 0.4
        return cat, key, prev
    if topic == "delivery_flight" and ex.get("already_ordered"):
        return cat, key, 0.25
    if topic == "warmth_advice" and ex.get("ask") == "ski_or_extreme":
        return cat, key, 0.3
    return cat, key, prev

# ---------------------------------------------------------------------------
# chat plan
# ---------------------------------------------------------------------------
def plan_chats(rng, customers):
    slots = []
    for wk in range(6):
        days = [START + timedelta(days=wk * 7 + i) for i in range(7)]
        for topic, (cat, key, counts, prev) in TOPICS.items():
            for d in spread_over_week(rng, counts[wk], days, lambda d, t=topic: dayweight(t, d)):
                slots.append((topic, d))
    rng.shuffle(slots)
    fresh_iter = iter(customers)
    used, plan = [], []
    for topic, d in slots:
        start = sample_time(rng, d)
        reuse_p = 0.45 if topic in POST_PURCHASE or topic == "exchange" else 0.10
        c = rng.choice(used) if (used and rng.random() < reuse_p) else next(fresh_iter)
        if c not in used:
            used.append(c)
        staff, reply, after_hours, band = staff_reply(rng, start)
        ex = {}
        sub, products, brief, facts = make_sub(rng, topic, d, c, ex, start, staff)
        pol = staff_policy(staff, topic, rng) if topic in ("colour_swap", "fit_swap", "warmth_swap") else None
        if pol:
            ex["staff_practice"] = pol
            practice = {"notes_ok": "Staff say they can do it if the customer writes it in the order notes (or WhatsApp order), subject to stock.",
                        "singles_only": "Staff say the bundle contents are fixed; the customer would have to buy single items at full price.",
                        "top_up_link": "Staff say they can do it: the customer orders the bundle and pays the price difference by a separate payment link."}[pol]
            facts = (facts + " " + practice).strip()
        outcome, reason = outcome_for(rng, topic, sub, ex, pol)
        # channel and entry point
        pid = products[0] if products else None
        channel = wchoice(rng, [("whatsapp", 42), ("marketplace_chat", 26), ("instagram", 15), ("web_chat", 17)])
        if topic in POST_PURCHASE and channel == "instagram":
            channel = "whatsapp"
        prefill = None
        if channel == "web_chat":
            entry = {"source": "website_chat_widget", "page": f"/products/{SLUG[pid]}" if pid else "/"}
            if pid: entry["product_id"] = pid
        elif channel == "marketplace_chat":
            entry = {"source": "marketplace_product_page" if pid else "marketplace_shop_page"}
            if pid:
                entry["product_id"] = pid
                if rng.random() < 0.6 and topic not in POST_PURCHASE:
                    prefill = f"[product card] {PROD[pid]['page']['title']} · RM{PRICE[pid]:.0f}"
        elif channel == "whatsapp" and pid and rng.random() < 0.5 and topic not in POST_PURCHASE and topic != "exchange":
            entry = {"source": "website_whatsapp_button", "product_id": pid, "page": f"/products/{SLUG[pid]}"}
            prefill = f"Hi Kabus Travel Wear! I'm interested in: {PNAME[pid]} https://kabus.example/products/{SLUG[pid]}"
        elif channel == "instagram":
            entry = {"source": "instagram", "via": rng.choice(["reel comment → DM", "story reply", "DM", "creator's post → DM"] if not in_range(d, "2026-11-04", "2026-11-12") else ["creator's post → DM", "reel comment → DM", "DM"])}
        else:
            entry = {"source": "whatsapp_direct"}
        if reply.date() > END and outcome in ORDERED:
            outcome, reason = "undecided", "no_reply_before_window_end"
        cat, rb, prev = label_key(topic, sub, ex)
        src = entry["source"] if entry["source"] in ENTRY_FACTOR else "whatsapp_direct"
        preventable = rng.random() < prev * ENTRY_FACTOR[src]
        fixed = if_fixed(rng, topic, outcome) if preventable else None
        asks = [{"role": "primary", "topic": topic, "sub": sub, "category": cat, "key": rb, "preventable_if_fixed": preventable, "if_fixed": fixed}]
        if topic == "exchange" and ex.get("exchange_kind") in ("footed_too_tight", "colour_packed_wrong", "wrong_size"):
            asks.append({"role": "also", "topic": "exchange", "sub": sub, "category": "policy", "key": "faq:exchange", "preventable_if_fixed": False, "if_fixed": None})
        if topic == "warmth_swap" and ex.get("stock_blocked") == "ultra":
            asks.append({"role": "also", "topic": topic, "sub": sub, "category": "option", "key": "option:layer_warmth", "preventable_if_fixed": rng.random() < 0.35, "if_fixed": None})
        secondary = None
        if topic in SECONDARY and rng.random() < SECONDARY_RATE[topic] and outcome not in ("post_purchase",):
            st = wchoice(rng, SECONDARY[topic])
            ex2 = {}
            if st == "promo" and week_of(d) not in (4, 6):
                st = "size_advice"
            s_sub, s_prod, s_brief, s_facts = make_sub(rng, st, d, c, ex2, start, staff)
            if st == "delivery_flight" and ex2.get("already_ordered"):
                ex2["already_ordered"] = False
            s_cat, s_rb, s_prev = label_key(st, s_sub, ex2)
            secondary = {"topic": st, "sub": s_sub, "brief": s_brief, "facts": s_facts, "products": s_prod}
            for k in ("trip", "correct_size", "verdict", "demand_item"):
                if k in ex2 and k not in ex:
                    ex["secondary_" + k] = ex2[k]
            asks.append({"role": "secondary", "topic": st, "sub": s_sub, "category": s_cat, "key": s_rb,
                         "preventable_if_fixed": rng.random() < s_prev * ENTRY_FACTOR[src], "if_fixed": None})
        hook = None
        if topic not in POST_PURCHASE and topic not in ("misc", "promo", "payment_issue", "order_status") and "trip" not in ex and rng.random() < 0.6:
            hook = trip_for(rng, d, gender=c["gender"])
        area = c["area"]
        plan.append({
            "id": None, "pack": PACK, "started_at": iso(start), "date": d.isoformat(), "week": week_of(d), "weekday": d.strftime("%a"),
            "channel": channel, "entry_point": entry, "prefill_message": prefill, "customer_id": c["id"],
            "customer_display_name": c["ig_handle"] if channel == "instagram" else c["display_name"], "customer_gender": c["gender"],
            "customer_area": f'{area["town"]}, {area["state"]}', "language_style": c["style"], "staff": staff, "first_reply_at": iso(reply),
            "after_hours": after_hours, "reply_speed": band, "length": wchoice(rng, [("short", 30), ("medium", 50), ("long", 20)]),
            "tone": rng.choice(TONES), "opening": pick_opening(rng, c), "typos": rng.choice(TYPO),
            "brief": brief, "hook": hook, "secondary": secondary, "outcome": outcome, "outcome_reason": reason,
            "labels": {"topic": topic, "sub": sub, "category": cat, "resolvable_by": rb, "preventable_if_fixed": preventable, "asks": asks, "products": products,
                       **{k: v for k, v in ex.items()}},
            "extra": {"staff_facts": facts},
        })
    plan.sort(key=lambda p: p["started_at"])
    for i, p in enumerate(plan):
        p["id"] = f"winter-t{i+1:04d}"
    return plan

# ---------------------------------------------------------------------------
# orders
# ---------------------------------------------------------------------------
SIZE_W = {"XS": 5, "S": 18, "M": 30, "L": 25, "XL": 15, "XXL": 7}

def line(pid, rng, d, sel=None, qty=1, contents=None):
    p = PROD[pid]
    sel = dict(sel or {})
    price = PRICE[pid]
    groups = {g["id"]: g for g in p["page"]["option_groups"]}
    for gid, g in groups.items():
        if gid in sel:
            continue
        vals = [v["id"] for v in g["values"] if not v.get("sold_out")]
        if gid == "size":
            for _ in range(20):
                s = wchoice(rng, [(v, SIZE_W.get(v, 10)) for v in vals])
                if stock_ok(pid, d, size=s, colour=sel.get("colour")):
                    break
            sel[gid] = s
        elif gid == "grade":
            sel[gid] = wchoice(rng, [(v, {"light": 18, "warm": 55, "extra": 27}.get(v, 10)) for v in vals])
        elif gid == "colour":
            for _ in range(20):
                c = wchoice(rng, [(v, {"black": 40, "grey": 20, "beige": 18, "navy": 12, "white": 5, "dusty_pink": 8, "olive": 10}.get(v, 5)) for v in vals])
                if stock_ok(pid, d, size=sel.get("size"), colour=c):
                    break
            sel[gid] = c
        elif gid == "style":
            sel[gid] = wchoice(rng, [("footed", 60), ("footless", 28), ("stirrup", 12)])
        else:
            sel[gid] = g.get("default") or vals[0]
    if "grade" in sel and "grade_prices" in p["attributes"]:
        price = p["attributes"]["grade_prices"][sel["grade"]]
    if pid in ("B01", "B02", "B03", "B04") and contents is None:
        contents = [dict(s) for s in p["components"]["slots"]]
        for s in contents:
            if s.get("colour") == "<chosen>":
                s["colour"] = sel.get("colour", "black")
    it = {"product_id": pid, "name": PNAME[pid], "quantity": qty, "unit_price": price, "selections": sel}
    if contents is not None:
        it["contents"] = contents
    return it

PRIMARY_MIX = [("B01", 20), ("B03", 12), ("B02", 14), ("B04", 7), ("W01", 16), ("W04", 9), ("W05", 4), ("W02", 3), ("W03", 2), ("W14", 6), ("W13", 4),
               ("W06", 1), ("W10", 1), ("W09", 1)]
ADDONS = [("W06", 18), ("W07", 10), ("W09", 12), ("W10", 14), ("W11", 10), ("W12", 16), ("W08", 4), ("W04", 8), ("W01", 8)]

def basket(rng, d, primary=None, add=True):
    if primary is None:
        mix = list(PRIMARY_MIX)
        if in_range(d, "2026-11-04", "2026-11-12"):
            mix = [(k, v * (2.6 if k == "B03" else 1)) for k, v in mix]
        if week_of(d) >= 5:
            mix = [(k, v * (1.4 if k in ("W14", "B04") else 1)) for k, v in mix]
        primary = wchoice(rng, mix)
    items = [line(primary, rng, d)]
    if add and rng.random() < 0.55:
        for _ in range(wchoice(rng, [(1, 60), (2, 28), (3, 12)])):
            a = wchoice(rng, ADDONS)
            if a not in [i["product_id"] for i in items]:
                items.append(line(a, rng, d, qty=wchoice(rng, [(1, 75), (2, 20), (3, 5)])))
    return items

def apply_discount(items, d, channel, rng):
    sub = sum(i["unit_price"] * i["quantity"] for i in items)
    disc, code = 0.0, None
    if channel == "website" and in_range(d, "2026-11-11", "2026-11-13") and sub >= 100 and rng.random() < 0.85:
        disc, code = money(sub * 0.11), "KABUS11"
    if channel == "website" and in_range(d, "2026-11-27", "2026-11-30"):
        b = sum(i["unit_price"] * i["quantity"] for i in items if i["product_id"] in ("B01", "B02", "B03", "B04"))
        if b:
            disc, code = money(b * 0.15), "BLACKFRIDAY (auto)"
    if channel == "marketplace" and (in_range(d, "2026-11-11", "2026-11-13") or in_range(d, "2026-11-27", "2026-11-29")) and rng.random() < 0.6:
        disc, code = money(min(15.0, sub * 0.08)), "marketplace voucher"
    return money(sub), disc, code

CANCEL_TEXT = {
    "wont_arrive_in_time": ["won't reach before my flight", "flight on {f}, parcel won't make it", "takut tak sampai sebelum flight", "delivery too slow for my trip", "need by {f}, too late"],
    "trip_cancelled_or_postponed": ["trip cancelled", "trip postponed to next year", "flight cancelled", "tak jadi pergi", "family emergency, cancelled trip"],
    "ordered_wrong_variant": ["wrong size", "salah pilih saiz", "picked the wrong colour", "picked footed by mistake", "wrong colour"],
    "duplicate_order": ["ordered twice", "double order", "accidentally ordered 2x"],
    "changed_mind": ["changed my mind", "found one from my sister", "bought at the mall already", "nak tukar barang lain"],
    "price_elsewhere": ["cheaper elsewhere", "found cheaper on another platform"],
}
EXCH_TEXT = {
    "wrong_size": ["too tight", "too loose", "size too small", "terlalu ketat", "too big, need smaller"],
    "footed_heel_pull": ["foot part pulls at heel", "footed part too short for me", "kaki bahagian tumit tertarik", "too short, I'm tall"],
    "wrong_colour_packed": ["asked for beige + grey in notes, got grey + grey", "wrong colour, I wrote in notes", "notes ignored, got 2 grey", "minta 1 hitam dapat 2 kelabu"],
    "itchy": ["itchy on skin", "gatal sikit", "wool feels scratchy"],
    "defective": ["seam came apart", "hole near armpit", "zip broken"],
}

def finalize(o):
    sub = sum(i["unit_price"] * i["quantity"] for i in o["items"])
    o["subtotal"] = money(sub)
    after = sub - o.get("discount", 0.0)
    o["shipping_fee"] = ship_fee(after, o["ship_to"]["state"], o["shipping_method"], o["ship_to"], promo_free_west=(o.get("discount_code") == "KABUS11"))
    if o["channel"] == "marketplace":
        o["shipping_fee"] = 0.0 if after >= 60 else (12.0 if o["ship_to"]["state"] in EAST else 5.0)
    adj = sum(a["amount"] for a in o.get("adjustments", []))
    o["adjustments_total"] = money(adj)
    o["total"] = money(after + o["shipping_fee"])
    o["total_paid"] = money(o["total"] + (adj if all(a.get("paid_at") for a in o.get("adjustments", [])) else 0))
    return o

def lifecycle(rng, o, chat_driven=None):
    """Fill timeline and status. chat_driven may force a status."""
    placed = parse(o["placed_at"])
    tl = {"paid_at": iso(placed + timedelta(seconds=rng.randint(20, 240)))}
    if o["status"] == "payment_failed":
        o["timeline"] = {"payment_failed_at": tl["paid_at"]}
        return o
    if o["shipping_method"] == "pickup":
        ready = placed + timedelta(minutes=rng.randint(40, 140))
        if not (11 <= ready.hour < 19) or ready.date().weekday() == 6 or ready.date() in DEEPAVALI:
            nd = ready.date() + timedelta(days=1)
            while nd.weekday() == 6 or nd in DEEPAVALI:
                nd += timedelta(days=1)
            ready = at(nd, 11, rng.randint(0, 50))
        tl["ready_for_pickup_at"] = iso(ready)
        coll = ready + timedelta(hours=rng.uniform(0.5, 30))
        if coll.date() > END:
            o["status"] = "ready_for_pickup"
        else:
            tl["collected_at"] = iso(coll); o["status"] = "collected"
    elif o["shipping_method"] == "express":
        disp = placed + timedelta(minutes=rng.randint(30, 90))
        tl["dispatched_at"] = iso(disp); tl["delivered_at"] = iso(disp + timedelta(minutes=rng.randint(45, 150)))
        o["status"] = "delivered"
    else:
        dd, lo, hi = arrival_range(placed, o["ship_to"]["state"])
        disp = at(dd, rng.randint(15, 18), rng.randint(0, 59)) if dd != placed.date() else max(placed + timedelta(minutes=30), at(dd, 15, rng.randint(0, 59)))
        if o["channel"] == "marketplace":
            disp = disp + timedelta(days=0)
        span = (hi - lo).days
        arr = lo + timedelta(days=rng.randint(0, max(0, span)))
        while arr.weekday() == 6 or arr in DEEPAVALI:
            arr += timedelta(days=1)
        tl["dispatched_at"] = iso(disp)
        if disp.date() > END:
            o["status"] = "processing"; tl.pop("dispatched_at")
        elif arr > END:
            o["status"] = "shipped"
        else:
            tl["delivered_at"] = iso(at(arr, rng.randint(10, 19), rng.randint(0, 59))); o["status"] = "delivered"
    o["timeline"] = tl
    return o

def cancel(rng, o, reason, resolution, when=None, text=None, flight=None):
    placed = parse(o["placed_at"])
    t = when or (placed + timedelta(minutes=rng.randint(20, 600)))
    o["status"] = {"refund": "cancelled_refunded", "store_credit": "cancelled_store_credit"}[resolution]
    o["timeline"] = {"paid_at": o.get("timeline", {}).get("paid_at", iso(placed + timedelta(seconds=90))), "cancelled_at": iso(t)}
    txt = text or rng.choice(CANCEL_TEXT[reason]).format(f=(flight or (placed.date() + timedelta(days=3))).strftime("%d/%m"))
    o["cancellation"] = {"reason_code": reason, "reason_text": txt, "resolution": resolution}
    return o

def exchange(rng, o, reason, shop_error=False, text=None, when=None):
    dl = o.get("timeline", {}).get("delivered_at") or o.get("timeline", {}).get("collected_at")
    if not dl:
        return o
    t = when or (parse(dl) + timedelta(days=rng.uniform(0.3, 5)))
    if t.date() > END:
        return o
    done = (t + timedelta(days=rng.randint(4, 8))).date() <= END
    o["exchange"] = {"requested_at": iso(t), "reason_code": reason, "reason_text": text or rng.choice(EXCH_TEXT[reason]), "shop_error": shop_error,
                     "status": "exchanged" if done else "exchange_in_progress"}
    if reason == "defective":
        o["exchange"]["status"] = "refunded" if rng.random() < 0.3 else o["exchange"]["status"]
    return o

def new_order(rng, placed, cust, items, channel, method="standard", area=None, status="ok", remarks=None, adjustments=None, discount_ok=True):
    area = area or cust["area"]
    sub, disc, code = apply_discount(items, placed.date(), channel, rng) if discount_ok else (money(sum(i["unit_price"] * i["quantity"] for i in items)), 0.0, None)
    o = {"id": None, "channel": channel, "placed_at": iso(placed), "customer_id": cust["id"], "items": items, "remarks": remarks,
         "adjustments": adjustments or [], "subtotal": sub, "discount": disc, "discount_code": code, "shipping_method": method,
         "ship_to": {"state": area["state"], "town": area["town"]}, "currency": "MYR",
         "payment_method": wchoice(rng, [("fpx", 42), ("card", 22), ("tng_ewallet", 16), ("duitnow_qr", 8), ("pay_later_3x", 12)]) if channel != "marketplace" else "marketplace_pay",
         "status": "payment_failed" if status == "failed" else "placed"}
    if o["payment_method"] == "pay_later_3x" and sub < 60:
        o["payment_method"] = "fpx"
    finalize(o)
    lifecycle(rng, o)
    return o

REMARKS_COLOUR = ["pls 1 {a} 1 {b}", "Can pack {a} + {b} instead of 2 grey? tq", "Duo: {a} & {b} please", "nak 1 {a} 1 {b} ye", "As discussed in chat: {a} + {b}",
                  "colour {a} and {b} pls", "1 grey 1 {b} if can", "Please change to {a} + {b}, thanks!"]
REMARKS_FIT = ["footless please", "pls change to footless", "nak yang tak bertapak (footless)", "stirrup style if can", "socks: crew instead of ankle pls",
               "As discussed: footless + crew socks", "change leggings to footless ya", "knee socks instead, will top up"]
REMARKS_WARM = ["both Warm pls, will pay difference", "change light to extra warm, will top up", "As discussed: Warm + Extra, will pay top-up", "nak dua2 extra warm", "upgrade to extra pls"]

def order_for_chat(rng, p, cust, by_cust_hist):
    lab = p["labels"]; topic = lab["topic"]; fr = parse(p["first_reply_at"]); st = parse(p["started_at"])
    d = st.date()
    ch = {"marketplace_chat": "marketplace", "whatsapp": wchoice(rng, [("website", 70), ("whatsapp_order", 30)]), "web_chat": "website", "instagram": "website"}[p["channel"]]
    area = cust["area"]
    if p["outcome"] in ORDERED:
        placed = fr + timedelta(minutes=rng.randint(4, 150))
        if placed.date() > END:
            placed = at(END, 23, 30)
        method = "standard"
        if p["outcome"] == "ordered_express":
            method = "express"; ch = "website"
        if p["outcome"] == "ordered_pickup":
            method = "pickup"; ch = "website"
        prim = (lab.get("products") or [None])[0]
        remarks, adj = None, []
        if topic == "colour_swap":
            sw = lab["swaps"]; tgt = [s["to"] for s in sw]
            if p["outcome"] == "ordered_with_swap":
                if lab.get("stock_blocked"):
                    tgt = [("black" if c == "beige" else c) for c in tgt]
                items = [line("B01", rng, d, {"size": lab["size"]}, contents=[{"slot": "top_1", "product_id": "W01", "grade": "warm", "colour": tgt[0]}, {"slot": "top_2", "product_id": "W01", "grade": "warm", "colour": tgt[1]}])]
                remarks = rng.choice(REMARKS_COLOUR).format(a=COL[tgt[0]].split(" ")[0].lower() if tgt[0] != "beige" else "beige", b=tgt[1])
            elif p["outcome"] == "ordered_other":
                items = [line("W01", rng, d, {"grade": "warm", "colour": tgt[0], "size": lab["size"]}), line("W01", rng, d, {"grade": "warm", "colour": tgt[1], "size": lab["size"]})]
                if tgt[0] == tgt[1]:
                    items = [line("W01", rng, d, {"grade": "warm", "colour": tgt[0], "size": lab["size"]}, qty=2)]
            else:
                items = [line("B01", rng, d, {"size": lab["size"]})]
        elif topic == "fit_swap":
            sw = {s["slot"]: s["to"] for s in lab["swaps"]}
            style = sw.get("leggings", "footed"); sock = sw.get("socks_1", "ankle")
            if p["outcome"] == "ordered_with_swap":
                items = [line("B02", rng, d, {"size": lab["size"]})]
                for s in items[0]["contents"]:
                    if s["slot"] == "leggings": s["style"] = style
                    if s["slot"].startswith("socks"): s["product_id"] = SOCK_ID[sock]
                remarks = rng.choice(REMARKS_FIT)
                if lab.get("top_up_myr"):
                    adj = [{"type": "top_up", "amount": float(lab["top_up_myr"]), "reason": f"socks upgrade to {sock}", "paid_at": None}]
            elif p["outcome"] == "ordered_other":
                items = [line("W04", rng, d, {"style": style, "grade": "warm", "size": lab["size"]}), line(SOCK_ID[sock], rng, d, qty=2)]
            else:
                items = [line("B02", rng, d, {"size": lab["size"]})]
        elif topic == "warmth_swap":
            sw = {s["slot"]: s["to"] for s in lab["swaps"]}
            g1, g2 = sw["top_warm"], sw["top_light"]
            if lab.get("stock_blocked") == "ultra":
                g1, g2 = "extra", "extra" if rng.random() < 0.5 else "warm"
            if p["outcome"] == "ordered_with_swap":
                items = [line("B03", rng, d, {"size": lab["size"]}, contents=[{"slot": "top_warm", "product_id": "W01", "grade": g1, "colour": "black"}, {"slot": "top_light", "product_id": "W01", "grade": g2, "colour": "black"}])]
                diff = (TOP_PRICE[g1] - TOP_PRICE["warm"]) + (TOP_PRICE[g2] - TOP_PRICE["light"])
                if diff > 0:
                    adj = [{"type": "top_up", "amount": float(diff), "reason": f"grade change to {g1} + {g2}", "paid_at": None}]
                remarks = rng.choice(REMARKS_WARM)
            else:
                items = [line("W01", rng, d, {"grade": g1, "colour": "black", "size": lab["size"]}), line("W01", rng, d, {"grade": g2, "colour": "black", "size": lab["size"]})]
        elif topic == "size_advice" and prim:
            sz = lab.get("correct_size")
            sel = {}
            if prim in ("B01", "B03", "W01", "W14", "W05"):
                sel["size"] = sz
            elif prim in ("B02", "W04"):
                sel["size"] = sz
                if lab.get("size_note") == "footless_or_stirrup_for_height" and prim == "W04":
                    sel["style"] = "footless"
            elif prim == "B04":
                sel["leggings_size"] = sz
            items = [line(prim, rng, d, sel)]
            if lab.get("size_note") == "footless_or_stirrup_for_height" and prim == "B02":
                for s in items[0]["contents"]:
                    if s["slot"] == "leggings": s["style"] = "footless"
                remarks = "footless pls (I'm tall)"
        elif topic == "bundle_request":
            items = [line("B01", rng, d), line("B02", rng, d)]
        elif topic == "demand_gap":
            items = basket(rng, d, "B04", add=False)
        elif topic == "group_order":
            n = lab.get("group_items", 22)
            items = [line("B01", rng, d, qty=max(2, n // 4)), line("B02", rng, d, qty=max(2, n // 4))]
            ch = "whatsapp_order"
        elif prim:
            items = basket(rng, d, prim)
        else:
            items = basket(rng, d)
        for i, it in enumerate(items):
            if it["product_id"] == "W01" and it["selections"].get("grade") == "ultra":
                it["selections"]["grade"] = "extra"; it["unit_price"] = TOP_PRICE["extra"]
        o = new_order(rng, placed, cust, items, ch, method=method, area=area, remarks=remarks, adjustments=adj)
        for a in o["adjustments"]:
            a["paid_at"] = iso(placed + timedelta(minutes=rng.randint(5, 90)))
        finalize(o)
        if o["status"] == "payment_failed":
            o["status"] = "placed"
        return [o]
    if p["outcome"] == "post_purchase":
        placed = st - timedelta(days=rng.uniform(1.0, 2.5) if topic in ("cancel_change", "payment_issue") else rng.uniform(3, 9))
        if topic == "cancel_change":
            placed = st - timedelta(hours=rng.uniform(1, 30))
        if topic == "delivery_flight":
            placed = st - timedelta(days=rng.uniform(0.6, 2.5))
        prim = (lab.get("products") or [None])[0]
        ek = lab.get("exchange_kind")
        if ek == "colour_packed_wrong":
            items = [line("B01", rng, placed.date())]
            remarks = rng.choice(REMARKS_COLOUR).format(a="grey", b=rng.choice(["beige", "black"]))
        elif ek == "footed_too_tight":
            items = [line("B02", rng, placed.date())]; remarks = None
        elif prim:
            items = basket(rng, placed.date(), prim); remarks = None
        else:
            items = basket(rng, placed.date()); remarks = None
        ch = {"marketplace_chat": "marketplace"}.get(p["channel"], "website")
        if lab.get("sub") == "marketplace_order":
            ch = "marketplace"
        o = new_order(rng, placed, cust, items, ch, area=area, remarks=remarks)
        if o["status"] == "payment_failed":
            o["status"] = "placed"; lifecycle(rng, o)
        out = [o]
        if topic == "exchange" and ek and ek != "pre_purchase_policy":
            # make sure it was delivered before the chat
            tl = o["timeline"]
            if not tl.get("delivered_at") or parse(tl["delivered_at"]) > st:
                o["status"] = "delivered"
                tl["dispatched_at"] = iso(placed + timedelta(hours=rng.uniform(3, 20)))
                tl["delivered_at"] = iso(st - timedelta(hours=rng.uniform(3, 40)))
            reason = {"wrong_size": "wrong_size", "footed_too_tight": "footed_heel_pull", "colour_packed_wrong": "wrong_colour_packed", "itchy_wool": "itchy", "not_warm_enough_after_trip": None}[ek]
            if reason:
                exchange(rng, o, reason, shop_error=(reason == "wrong_colour_packed"), when=st)
            else:
                o["return_request"] = {"requested_at": iso(st), "reason_text": "not warm enough on my trip", "status": "declined_worn_item"}
        if topic == "cancel_change":
            var = lab.get("staff_variant"); kind = lab.get("change_kind")
            o["timeline"] = {"paid_at": iso(placed + timedelta(seconds=90))}
            o["status"] = "placed"
            when = parse(p["first_reply_at"]) + timedelta(minutes=rng.randint(5, 240))
            reason = {"trip_cancelled": "trip_cancelled_or_postponed", "wont_arrive_in_time": "wont_arrive_in_time", "wrong_size_before_dispatch": "ordered_wrong_variant",
                      "ordered_twice": "duplicate_order", "changed_mind_colour": "ordered_wrong_variant", "change_address": None}[kind]
            if kind == "ordered_twice":
                dup = new_order(rng, placed + timedelta(minutes=rng.randint(1, 6)), cust, [dict(i) for i in items], ch, area=area)
                dup["status"] = "placed"
                out.append(dup)
                target = dup
            else:
                target = o
            if var in ("A",) and reason:
                cancel(rng, target, reason, "refund", when=when)
            elif var == "B" and reason:
                cancel(rng, target, reason, "store_credit", when=when)
            elif var == "D" and reason:
                if rng.random() < 0.6:
                    cancel(rng, target, reason, rng.choice(["refund", "store_credit"]), when=when + timedelta(hours=rng.uniform(3, 20)))
                else:
                    lifecycle(rng, target)
            else:
                lifecycle(rng, target)
                if kind in ("wrong_size_before_dispatch", "changed_mind_colour") and var == "A":
                    target["notes"] = "Variant changed by staff before dispatch."
            if kind == "change_address":
                lifecycle(rng, o)
                o["notes"] = "Address corrected by staff before dispatch." if var == "A" else "Address change requested in chat."
            if kind == "ordered_twice":
                lifecycle(rng, o)
        if topic == "payment_issue":
            pp = lab.get("payment_problem")
            if pp == "fpx_deducted_no_order":
                o["payment_method"] = "fpx"
                o["status"] = "payment_failed"; o["timeline"] = {"payment_failed_at": iso(placed + timedelta(seconds=60))}
                o["placed_at"] = iso(st - timedelta(minutes=rng.randint(5, 50)))
            elif pp == "double_charged":
                dup = new_order(rng, placed + timedelta(minutes=2), cust, [dict(i) for i in items], ch, area=area)
                cancel(rng, dup, "duplicate_order", "refund", when=parse(p["first_reply_at"]) + timedelta(minutes=30))
                out.append(dup)
            elif pp == "pay_later_rejected":
                o["status"] = "payment_failed"; o["timeline"] = {"payment_failed_at": iso(placed + timedelta(seconds=60))}
                o["payment_method"] = "pay_later_3x"; o["placed_at"] = iso(st - timedelta(minutes=rng.randint(3, 30)))
        if topic in ("order_status", "delivery_flight") and o["status"] == "delivered" and parse(o["timeline"]["delivered_at"]) < st:
            o["status"] = "shipped"; o["timeline"].pop("delivered_at", None)
            if not o["timeline"].get("dispatched_at"):
                o["timeline"]["dispatched_at"] = iso(placed + timedelta(hours=5))
        return out
    return []

def plan_orders(rng, plan, customers):
    cust = {c["id"]: c for c in customers}
    orders, linked = [], {}
    for p in plan:
        ol = order_for_chat(rng, p, cust[p["customer_id"]], None)
        orders += ol
        if ol:
            linked[p["id"]] = ol
    # background orders (no chat)
    brng = random.Random(SEED + 7)
    seen = sorted({o["customer_id"] for o in orders})
    seen_set = set(seen)
    fresh = (c for c in customers if c["id"] not in seen_set)
    for d in daterange(START, END):
        base = 52 + 2.2 * (d - START).days            # ~52/day in week 1 -> ~142/day by 29 Nov
        w = [1.0, 0.95, 0.95, 1.0, 1.05, 1.12, 1.08][d.weekday()]
        if d == date(2026, 10, 25) or d == date(2026, 10, 26) or in_range(d, "2026-11-25", "2026-11-26"): w *= 1.3
        if in_range(d, "2026-11-04", "2026-11-10"): w *= 1.25
        if d in DEEPAVALI: w *= 0.75
        w *= {date(2026, 11, 11): 2.7, date(2026, 11, 12): 1.8, date(2026, 11, 13): 1.4, date(2026, 11, 27): 2.3, date(2026, 11, 28): 1.9, date(2026, 11, 29): 1.6}.get(d, 1.0)
        target = int(round(base * w * (0.93 + brng.random() * 0.14)))
        have = sum(1 for o in orders if o["placed_at"][:10] == d.isoformat())
        for _ in range(max(0, target - have)):
            t = sample_time(brng, d)
            if brng.random() < 0.10 and seen:
                c = cust[brng.choice(seen)]
            else:
                c = next(fresh, None) or brng.choice(customers); seen.append(c["id"])
            ch = wchoice(brng, [("website", 58), ("marketplace", 36), ("whatsapp_order", 6)])
            method = "standard"
            if ch == "website" and express_zone(c["area"]) and brng.random() < (0.05 if week_of(d) < 5 else 0.12) and express_ok(t, c["area"]):
                method = "express"
            elif ch == "website" and express_zone(c["area"]) == "within_15km" and brng.random() < 0.08:
                method = "pickup"
            items = basket(brng, d)
            remarks, adj = None, []
            prim = items[0]
            wk = week_of(d)
            if prim["product_id"] == "B01" and brng.random() < [0.16, 0.18, 0.2, 0.2, 0.19, 0.19][wk - 1]:
                b = wchoice(brng, [("beige", 40), ("black", 35), ("navy", 15), ("white", 10)])
                if not stock_ok("W01", d, size=prim["selections"]["size"], colour=b):
                    b = "black"
                remarks = brng.choice(REMARKS_COLOUR).format(a="grey", b=b)
                if brng.random() < 0.88:               # staff honoured the note (usually)
                    prim["contents"][1]["colour"] = b
                    prim["remark_honoured"] = True
                else:
                    prim["remark_honoured"] = False
            elif prim["product_id"] == "B02" and brng.random() < [0.10, 0.13, 0.15, 0.17, 0.18, 0.19][wk - 1]:
                remarks = brng.choice(REMARKS_FIT[:7])
                if "crew" in remarks:
                    for s in prim["contents"]:
                        if s["slot"].startswith("socks"): s["product_id"] = "W07"
                    adj = [{"type": "top_up", "amount": 4.0, "reason": "socks upgrade to crew", "paid_at": None}]
                else:
                    for s in prim["contents"]:
                        if s["slot"] == "leggings": s["style"] = "stirrup" if "stirrup" in remarks else "footless"
                prim["remark_honoured"] = True
            elif prim["product_id"] == "B03" and brng.random() < [0.06, 0.07, 0.14, 0.14, 0.13, 0.14][wk - 1]:
                remarks = brng.choice(REMARKS_WARM)
                g1, g2 = ("warm", "extra") if "extra" in remarks.lower() and "dua2" not in remarks else (("extra", "extra") if "dua2" in remarks else ("warm", "warm"))
                prim["contents"][0]["grade"] = g1; prim["contents"][1]["grade"] = g2
                diff = (TOP_PRICE[g1] - TOP_PRICE["warm"]) + (TOP_PRICE[g2] - TOP_PRICE["light"])
                adj = [{"type": "top_up", "amount": float(diff), "reason": f"grade change to {g1} + {g2}", "paid_at": None}]
                prim["remark_honoured"] = True
            status = "failed" if brng.random() < (0.035 if not (in_range(d, "2026-11-11", "2026-11-11") or in_range(d, "2026-11-27", "2026-11-27")) else 0.07) else "ok"
            o = new_order(brng, t, c, items, ch, method=method, remarks=remarks, adjustments=adj)
            if status == "failed" and ch != "marketplace":
                o["status"] = "payment_failed"; o["timeline"] = {"payment_failed_at": iso(t + timedelta(seconds=50))}
            for a in o["adjustments"]:
                if brng.random() < 0.82:
                    a["paid_at"] = iso(t + timedelta(minutes=brng.randint(10, 600)))
            if o["adjustments"] and not all(a.get("paid_at") for a in o["adjustments"]):
                # unpaid top-up: staff packed the original contents and noted it
                prim["contents"] = [dict(s) for s in PROD[prim["product_id"]]["components"]["slots"]]
                for s in prim["contents"]:
                    if s.get("colour") == "<chosen>":
                        s["colour"] = prim["selections"].get("colour", "black")
                prim["remark_honoured"] = False
                o["notes"] = "Top-up link not paid; packed the standard set."
            finalize(o)
            # cancellations
            if o["status"] in ("processing", "shipped", "delivered", "collected", "ready_for_pickup", "placed"):
                pc = 0.035 + (0.03 if wk >= 5 else 0) + (0.02 if o["adjustments"] else 0)
                if brng.random() < pc:
                    reason = wchoice(brng, [("wont_arrive_in_time", 10 + 12 * (wk >= 5)), ("trip_cancelled_or_postponed", 12), ("ordered_wrong_variant", 14),
                                             ("duplicate_order", 6), ("changed_mind", 10), ("price_elsewhere", 5)])
                    if o["adjustments"] and brng.random() < 0.5:
                        reason = "changed_mind"; txt = brng.choice(["too troublesome to pay extra", "top-up link expired, just cancel", "malas nak top up, cancel je"])
                    else:
                        txt = None
                    res = wchoice(brng, [("refund", 70), ("store_credit", 30)])
                    cancel(brng, o, reason, res, text=txt, when=t + timedelta(minutes=brng.randint(15, 900)))
            # exchanges and returns on delivered orders
            if o["status"] in ("delivered", "collected"):
                r = brng.random()
                if prim.get("remark_honoured") is False and prim["product_id"] == "B01" and remarks and brng.random() < 0.6:
                    exchange(brng, o, "wrong_colour_packed", shop_error=True)
                elif prim["product_id"] in ("B02", "W04") and any(s.get("style") == "footed" for s in prim.get("contents", [])) | (prim["selections"].get("style") == "footed") and c["body"]["height_cm"] > 165 and c["gender"] == "f" and r < 0.22:
                    exchange(brng, o, "footed_heel_pull")
                elif r < 0.035:
                    exchange(brng, o, "wrong_size")
                elif r < 0.045:
                    exchange(brng, o, "itchy")
                elif r < 0.05:
                    exchange(brng, o, "defective", shop_error=True)
            orders.append(o)
    orders.sort(key=lambda o: o["placed_at"])
    for i, o in enumerate(orders):
        o["id"] = f"KB-{10001 + i}"
    for p in plan:
        ol = linked.get(p["id"], [])
        p["linked_order_ids"] = [o["id"] for o in ol]
        p["linked_order_id"] = ol[0]["id"] if ol else None
    return orders


WOOL_IDS = {"W06", "W07", "W08"}

def has_wool(o):
    for it in o["items"]:
        if it["product_id"] in WOOL_IDS or it["selections"].get("grade") in ("extra", "ultra"):
            return True
        for c in it.get("contents") or []:
            if c.get("product_id") in WOOL_IDS or c.get("grade") in ("extra", "ultra"):
                return True
    return False

def fix_exchange_reasons(orders, plan):
    """No RNG: an 'itchy' exchange only makes sense on an order with merino wool; otherwise it is a size exchange."""
    linked = {i for p in plan for i in p.get("linked_order_ids", [])}
    n = 0
    for o in orders:
        ex = o.get("exchange")
        if ex and ex["reason_code"] == "itchy" and o["id"] not in linked and not has_wool(o):
            h = int(hashlib.sha256(o["id"].encode()).hexdigest()[:6], 16)
            ex["reason_code"] = "wrong_size"; ex["reason_text"] = EXCH_TEXT["wrong_size"][h % len(EXCH_TEXT["wrong_size"])]
            n += 1
    return n

def remark_from_contents(o, topic, oid):
    it = o["items"][0]
    h = int(hashlib.sha256(oid.encode()).hexdigest()[:6], 16)
    if topic == "colour_swap":
        c = [x["colour"] for x in it["contents"]]
        t = ["Duo colours: {a} + {b} pls", "pls pack 1 {a} 1 {b}", "As discussed in chat: {a} + {b}", "nak {a} dengan {b} ye", "{a} & {b} please, tq"][h % 5]
        return t.format(a=c[0], b=c[1])
    if topic == "fit_swap":
        style = [x.get("style") for x in it["contents"] if x["slot"] == "leggings"][0]
        sock = {"W06": "ankle", "W07": "crew", "W08": "knee-high"}[[x["product_id"] for x in it["contents"] if x["slot"] == "socks_1"][0]]
        parts = ([f"{style} leggings"] if style != "footed" else []) + ([f"{sock} socks"] if sock != "ankle" else [])
        body = " + ".join(parts) if parts else "standard set"
        t = ["As discussed: {x}", "pls change to {x}", "{x} pls, tq", "change: {x} (will pay top-up if any)"][h % 4]
        return t.format(x=body)
    if topic == "warmth_swap":
        g = [GRADE[x["grade"]]["label"] for x in it["contents"]]
        t = ["As discussed: {a} + {b}, will pay top-up", "pls pack {a} + {b}", "{a} & {b} ya, will pay the difference", "change to {a} + {b} pls"][h % 4]
        return t.format(a=g[0], b=g[1])
    return o.get("remarks")

def align_chat_remarks(orders, plan):
    """No RNG: order notes on chat-linked bundle changes say what was agreed and packed, except threads whose chat
    text discusses a wrong note (listed in _build/winter/remark_keep.json)."""
    path = os.path.join(ROOT, "_build", PACK, "remark_keep.json")
    keep = set(json.load(open(path))) if os.path.exists(path) else set()
    by = {o["id"]: o for o in orders}
    n = 0
    for p in plan:
        if p["outcome"] != "ordered_with_swap" or not p.get("linked_order_id") or p["id"] in keep:
            continue
        o = by[p["linked_order_id"]]
        if o.get("remarks") and o["items"][0].get("contents"):
            new = remark_from_contents(o, p["labels"]["topic"], o["id"])
            if new != o["remarks"]:
                o["remarks"] = new; n += 1
    return n

def fix_bundle_stock_and_failed(orders):
    """No RNG. (a) Leggings packed in B02/B04 must respect W04 stock (beige XL unavailable): pack black instead.
    (b) payment_failed orders: failure time just after placed_at, nothing paid, no fulfilment."""
    n_stock = n_fail = 0
    for o in orders:
        d = parse(o["placed_at"]).date()
        for it in o["items"]:
            if it["product_id"] in ("B02", "B04"):
                size = it["selections"].get("size") or it["selections"].get("leggings_size")
                for c in it.get("contents") or []:
                    if c["slot"] == "leggings" and not stock_ok("W04", d, size=size, colour=c.get("colour")):
                        c["colour"] = "black"; n_stock += 1
                        if it["selections"].get("colour") and it["product_id"] == "B02":
                            it["selections"]["colour"] = "black"
        if o["status"] == "payment_failed":
            o["timeline"] = {"payment_failed_at": iso(parse(o["placed_at"]) + timedelta(seconds=50))}
            o["total_paid"] = 0.0
            for a in o.get("adjustments", []):
                a["paid_at"] = None
            for k in ("cancellation", "exchange", "return_request"):
                o.pop(k, None)
            n_fail += 1
    return n_stock, n_fail

def order_summary(ol):
    if not ol:
        return None
    o = ol[0]
    items = []
    for it in o["items"]:
        sel = ", ".join(f"{k}: {v}" for k, v in it.get("selections", {}).items())
        s = f'{it["quantity"]} x {it["name"]}' + (f" ({sel})" if sel else "")
        if it.get("contents"):
            parts = []
            for c in it["contents"]:
                bits = [PNAME[c["product_id"]].split(" (")[0]]
                if c.get("grade"): bits.append(GRADE[c["grade"]]["label"])
                if c.get("style"): bits.append(c["style"])
                if c.get("colour"): bits.append(COL.get(c["colour"], c["colour"]))
                parts.append(" ".join(bits))
            s += " — packed: " + "; ".join(parts)
        items.append(s)
    out = {"order_id_placeholder": "{ORDER_ID}", "channel": o["channel"], "placed_at": o["placed_at"], "items": items, "total_myr": o["total"],
           "shipping": f'{o["shipping_method"]} to {o["ship_to"]["town"]}, {o["ship_to"]["state"]} (fee RM{o["shipping_fee"]:.2f})', "status": o["status"],
           "timeline": o.get("timeline")}
    if o.get("discount"): out["discount"] = f'RM{o["discount"]:.2f} ({o["discount_code"]})'
    if o.get("remarks"): out["remarks"] = o["remarks"]
    if o.get("adjustments"): out["top_up"] = "; ".join(f'RM{a["amount"]:.2f} {a["reason"]} ({"paid" if a.get("paid_at") else "unpaid"})' for a in o["adjustments"])
    for k in ("cancellation", "exchange", "return_request", "notes"):
        if o.get(k): out[k] = o[k]
    if len(ol) > 1: out["second_order"] = {"status": ol[1]["status"], "note": "second identical order a few minutes later"}
    return out

# ---------------------------------------------------------------------------
# reviews (writer briefs; text is written later)
# ---------------------------------------------------------------------------
def plan_reviews(rng, orders, customers):
    cust = {c["id"]: c for c in customers}
    out = []
    for o in orders:
        tl = o.get("timeline", {})
        dl = tl.get("delivered_at") or tl.get("collected_at")
        if not dl or o["status"] not in ("delivered", "collected") and not o.get("exchange"):
            continue
        if rng.random() > (0.13 if o["channel"] == "marketplace" else 0.09):
            continue
        posted = parse(dl) + timedelta(days=rng.uniform(0.5, 9))
        if posted.date() > END:
            continue
        prim = o["items"][0]
        pid = prim["product_id"]
        c = cust[o["customer_id"]]
        themes, rating = [], wchoice(rng, [(5, 58), (4, 27), (3, 9), (2, 4), (1, 2)])
        ex = o.get("exchange") or {}
        if ex.get("reason_code") == "wrong_colour_packed":
            themes.append("asked for mixed colours in the order notes but got grey + grey; wishes they could pick colours on the page"); rating = rng.choice([1, 2, 3])
        elif ex.get("reason_code") == "footed_heel_pull":
            themes.append("footed leggings pull at the heel / too short for their height; wishes the set came footless"); rating = rng.choice([2, 3, 3, 4])
        elif ex.get("reason_code") == "itchy":
            themes.append("wool feels a bit itchy"); rating = rng.choice([3, 4])
        elif ex.get("reason_code") == "wrong_size":
            themes.append("size didn't fit, exchanging; sizing could be clearer"); rating = rng.choice([3, 4])
        if pid == "B01" and prim.get("remark_honoured"):
            themes.append("happy the shop packed the mixed colours they asked for in the notes"); rating = max(rating, 4)
        if pid == "B01" and not prim.get("remark_honoured") and not ex and rng.random() < 0.3:
            themes.append("good value, but wishes the Duo came in other colours, not just grey")
        if pid == "B03" and rng.random() < 0.5:
            lab = prim["contents"][1]["grade"] if prim.get("contents") else "light"
            if lab == "light" and rng.random() < 0.5:
                themes.append("the Light top was too thin for the cold days of their trip (Seoul/Hokkaido)"); rating = min(rating, 3)
            else:
                themes.append("the Warm + Light combo worked well for Tokyo/Osaka")
        if pid in ("B02", "W04") and not ex:
            themes.append(rng.choice(["fleece inside very warm", "comfortable under jeans", "wish there was a footless option in the set", "true to size"]))
        if prim.get("selections", {}).get("grade") == "extra" or any(s.get("grade") == "extra" for s in prim.get("contents", []) or []):
            themes.append("Extra Warm kept them warm at sub-zero temperatures")
        if o["shipping_method"] == "express":
            themes.append("same-day express saved them before the flight")
        disp = tl.get("dispatched_at")
        if disp and dl and (parse(dl) - parse(disp)).days >= 4 and o["ship_to"]["state"] not in EAST:
            themes.append("delivery slower than expected" + (" (courier backlog after 11.11)" if BACKLOG[0] <= parse(disp).date() <= BACKLOG[1] else "")); rating = min(rating, 3)
        if not themes:
            themes.append(rng.choice(["soft and warm", "good value", "fast delivery", "fits well", "packed nicely", "will buy again for next trip", "thin but warm, not bulky", "colour as pictured"]))
        out.append({"id": None, "order_id": o["id"], "product_id": pid, "product_name": PNAME[pid], "channel": o["channel"], "posted_at": iso(posted), "rating": rating,
                    "customer_display_name": c["display_name"], "language_style": c["style"], "themes": themes[:2], "length": wchoice(rng, [("one_line", 50), ("two_three_sentences", 40), ("short_paragraph", 10)])})
    out.sort(key=lambda r: r["posted_at"])
    for i, r in enumerate(out):
        r["id"] = f"winter-r{i+1:04d}"
    return out

# ---------------------------------------------------------------------------
# events (website funnel; marketplace order counts)
# ---------------------------------------------------------------------------
ATC_BASE = {"B01": 0.12, "B02": 0.10, "B03": 0.11, "B04": 0.07, "W01": 0.09, "W02": 0.06, "W03": 0.05, "W04": 0.08, "W05": 0.06, "W06": 0.08, "W07": 0.07, "W08": 0.05,
            "W09": 0.07, "W10": 0.07, "W11": 0.06, "W12": 0.09, "W13": 0.05, "W14": 0.04}

def build_events(rng, orders, plan):
    pur = defaultdict(Counter); units = defaultdict(Counter); rev = defaultdict(float); n = Counter(); mk = Counter(); mrev = defaultdict(float); wa = Counter()
    for o in orders:
        if o["status"] == "payment_failed":
            continue
        d = o["placed_at"][:10]
        if not (START.isoformat() <= d <= END.isoformat()):
            continue
        if o["channel"] == "marketplace":
            mk[d] += 1; mrev[d] += o["total"]; continue
        if o["channel"] == "whatsapp_order":
            wa[d] += 1
        n[d] += 1; rev[d] += o["total"]
        seen = set()
        for it in o["items"]:
            units[d][it["product_id"]] += it["quantity"]
            if it["product_id"] not in seen:
                pur[d][it["product_id"]] += 1; seen.add(it["product_id"])
    chats = defaultdict(Counter)
    for p in plan:
        pid = p["entry_point"].get("product_id")
        if pid and p["channel"] in ("web_chat", "whatsapp") and p["entry_point"]["source"] != "whatsapp_direct":
            chats[p["date"]][pid] += 1
    rows, site = [], []
    for d in daterange(START, END):
        ds = d.isoformat(); tv = tc = 0
        for pid in PNAME:
            pu = pur[ds][pid]
            atc = max(pu, int(round(pu / (0.30 * (0.9 + rng.random() * 0.2))))) if pu else rng.randint(0, 4)
            base = ATC_BASE[pid]
            if pid == "B03" and in_range(d, "2026-11-04", "2026-11-11"):
                base *= 0.75           # creator traffic: many lookers, lower add-to-cart rate
            views = int(round(atc / (base * (0.9 + rng.random() * 0.2)))) if atc else rng.randint(10, 40)
            cr = (0.035 if pid in ("B01", "B02", "B03", "W01", "W04") else 0.015) * (0.85 + rng.random() * 0.3)
            co = max(chats[ds][pid] + rng.randint(0, 2), int(round(views * cr)))
            rows.append({"date": ds, "product_id": pid, "views": views, "chat_opens": co, "add_to_cart": atc, "orders_containing": pu, "units_sold": units[ds][pid]})
            tv += views; tc += co
        ch = int(round(n[ds] / (0.58 * (0.95 + rng.random() * 0.1))))
        sess = int(round(tv / 2.75 / (0.62 + rng.random() * 0.04)))
        site.append({"date": ds, "weekday": d.strftime("%a"), "sessions": sess, "product_page_views": tv, "chat_opens": tc,
                     "sessions_with_add_to_cart": int(round(ch / 0.5)), "checkouts_started": ch, "website_orders": n[ds], "website_revenue_myr": round(rev[ds], 2),
                     "of_which_whatsapp_orders": wa[ds], "marketplace_orders": mk[ds], "marketplace_revenue_myr": round(mrev[ds], 2)})
    stock = []
    for p in CAT["products"]:
        st = p.get("stock", {})
        for tok in st.get("unavailable_tokens", []):
            stock.append({"product_id": p["id"], "variant": tok, "unavailable_from": st.get("unavailable_from", {}).get(tok), "restock_expected": st.get("restock", {}).get(tok)})
    return site, rows, stock

# ---------------------------------------------------------------------------
# truth: effects and matchers
# ---------------------------------------------------------------------------
BUNDLE_PAGES = ["product:B01", "product:B02", "product:B03", "product:B04"]
EFFECTS = {
    "note": "Simulation assumptions for re-running events after a fix goes live: multiply baseline rates in events.json by these factors from the day the fix is live. Assumptions, not measurements.",
    "option:duo_colour": {"B01": {"add_to_cart_rate": 1.18, "chat_open_rate": 0.55}, "orders": "colour requests move from order notes to the option; packing errors from missed notes stop", "exchanges": "wrong_colour_packed exchanges fall to ~0"},
    "option:legs_fit": {"B02": {"add_to_cart_rate": 1.12, "chat_open_rate": 0.6}, "exchanges": "footed_heel_pull exchanges fall by ~70% when footless/stirrup is offered with the size guide"},
    "option:layer_warmth": {"B03": {"add_to_cart_rate": 1.15, "chat_open_rate": 0.6}, "orders": "top-up payment links disappear; fewer cancellations from unpaid top-ups"},
    "info:warmth_guide": {"B03": {"chat_open_rate": 0.8}, "W01": {"chat_open_rate": 0.75, "add_to_cart_rate": 1.05}, "returns": "fewer 'not warm enough' complaints"},
    "info:size_guide": {pid: {"add_to_cart_rate": 1.08, "chat_open_rate": 0.7} for pid in ("B01", "B02", "B03", "W01", "W04", "W05", "W14")},
    "faq:delivery_timing": {"site": {"chat_opens": 0.95}, "cancellations": "wont_arrive_in_time cancellations fall by ~50% (buyers see the cut-off before paying)"},
    "info:material": {"W01": {"chat_open_rate": 0.9}, "W06": {"chat_open_rate": 0.9}},
    "info:jacket_specs": {"W14": {"chat_open_rate": 0.75}},
    "faq:exchange": {"site": {"chat_opens": 0.98}},
    "faq:hand_warmers": {"W12": {"chat_open_rate": 0.7}},
    "findability:long_top": {"W03": {"views": 1.8, "add_to_cart_rate": 1.1}},
    "findability:mens_long_johns": {"W05": {"views": 1.5}},
    "findability:hand_warmers": {"W12": {"views": 1.3}},
    "bundle:family_pack": {"orders": "about 30% of family/couple askers buy the bundle instead of separate items; AOV +RM20 on those orders (assumption)"},
}
MATCHERS = {
    "how_to_use": "An ask is resolved when a LIVE patch matches its key. <ask_product> = the ask's thread labels.products[0] (or entry_point.product_id). A 'store' target matches every ask. A thread's main need is resolved if its primary ask is resolved and preventable, OR any 'also' ask is; it disappears only if every secondary ask is also resolved and preventable.",
    "option:duo_colour": {"patch_types": ["add_option_group"], "target": "product:B01", "group_type": "slots", "values_must_include": "every labels.swaps[].to of the thread", "must_respect": "stock (beige M/L unavailable 6 Nov – 10 Dec)"},
    "option:legs_fit": {"patch_types": ["add_option_group"], "target": "product:B02", "values_must_include": "every labels.swaps[].to of the thread (leggings style and/or sock type)", "surcharges": {"socks:crew": 2.0, "socks:knee": 5.0, "style:footless": 0, "style:stirrup": 0}},
    "option:layer_warmth": {"patch_types": ["add_option_group"], "target": "product:B03", "values_must_include": "every labels.swaps[].to of the thread", "surcharges": "single-price differences: warm +10 over light, extra +16 over warm / +26 over light", "never_values": ["grade:ultra"]},
    "blocked:ultra_warm": {"never": True, "reason": "Ultra Warm sold out until 2027-01-15 (rules.unavailable)"},
    "info:warmth_guide": {"patch_types": ["add_info_block", "add_faq"], "target_any": ["product:<ask_product>", "category:tops", "category:bundles", "store"], "must_cite_any": ["policy:POL-WARMTH-GUIDE", "policy:POL-WARMTH-RATING"], "must_not": "claim guarantees (rules.claims.warmth)"},
    "info:size_guide": {"patch_types": ["add_info_block", "add_faq"], "target_any": ["product:<ask_product>", "category:<ask_product_category>"], "must_cite": ["catalog:size_chart"], "must_cite_any": ["catalog:<ask_product>.attributes.size_rule", "catalog:<ask_product>.attributes"], "note": "A store-wide 'size up if unsure' tip doesn't resolve leggings asks (footed height rule) or base-layer asks (snug fit)."},
    "faq:delivery_timing": {"patch_types": ["add_faq", "add_notice", "add_info_block"], "target_any": ["store", "product:*", "category:*"], "must_cite_any": ["policy:POL-SHIPPING", "policy:POL-EXPRESS"]},
    "faq:exchange": {"patch_types": ["add_faq", "add_notice"], "target_any": ["store", "product:*"], "must_cite_any": ["policy:POL-EXCHANGE", "policy:POL-DEFECTIVE"]},
    "info:material": {"patch_types": ["add_info_block", "add_faq"], "target_any": ["product:<ask_product>"], "must_cite_any": ["catalog:<ask_product>.attributes", "policy:POL-CARE", "catalog:warmth_grades"]},
    "info:jacket_specs": {"patch_types": ["add_info_block", "add_faq"], "target_any": ["product:W14", "product:W13", "category:outerwear"], "must_cite_any": ["catalog:W14.attributes", "catalog:W13.attributes"], "must_not": "say waterproof"},
    "faq:hand_warmers": {"patch_types": ["add_faq", "add_info_block"], "target_any": ["product:W12", "store"], "must_cite": ["policy:POL-HAND-WARMERS"]},
    "findability:long_top": {"patch_types": ["update_content", "add_info_block", "add_faq"], "target_any": ["category:tops", "store", "product:W01"], "must_mention_any": ["W03", "Long Thermal Top"]},
    "findability:mens_long_johns": {"patch_types": ["update_content", "add_info_block", "add_faq"], "target_any": ["category:bottoms", "product:W04", "product:B04", "store"], "must_mention_any": ["W05", "Long Johns"]},
    "findability:hand_warmers": {"patch_types": ["update_content", "add_info_block", "add_faq"], "target_any": ["category:accessories", "store"], "must_mention_any": ["W12", "Hand Warmer"]},
    "bundle:family_pack": {"patch_types": ["add_bundle"], "bundle_must_include_any": ["B01", "W01"], "requires_merchant_approval": True},
    "policy_gap:cancel_change": {"requires": "the merchant writes a cancellation/change policy; then an add_faq citing it on 'store'"},
    "demand_gap:*": {"never": True, "route": "merchant_inbox"},
    "none:*": {"never": True},
}

def stats(plan, orders, reviews):
    by_week = defaultdict(Counter)
    for p in plan:
        by_week[p["week"]][p["labels"]["topic"]] += 1
    paid = [o for o in orders if o["status"] != "payment_failed"]
    st = {"threads": len(plan), "per_week_total": {w: sum(c.values()) for w, c in sorted(by_week.items())},
          "per_week_topic": {w: dict(c.most_common()) for w, c in sorted(by_week.items())},
          "channels": dict(Counter(p["channel"] for p in plan)), "language_styles": dict(Counter(p["language_style"] for p in plan)),
          "outcomes": dict(Counter(p["outcome"] for p in plan)), "staff": dict(Counter(p["staff"] for p in plan)),
          "with_secondary": sum(1 for p in plan if p["secondary"]), "orders": len(orders), "paid_orders": len(paid),
          "orders_by_channel": dict(Counter(o["channel"] for o in paid)), "order_status": dict(Counter(o["status"] for o in orders)),
          "orders_linked_to_chats": sum(len(p["linked_order_ids"]) for p in plan),
          "aov_myr": round(sum(o["total"] for o in paid) / len(paid), 2),
          "orders_per_week": dict(Counter(week_of(D(o["placed_at"][:10])) for o in paid if START.isoformat() <= o["placed_at"][:10] <= END.isoformat())),
          "cancellations": dict(Counter(o["cancellation"]["reason_code"] for o in orders if o.get("cancellation"))),
          "cancellation_resolution": dict(Counter(o["cancellation"]["resolution"] for o in orders if o.get("cancellation"))),
          "exchanges": dict(Counter(o["exchange"]["reason_code"] for o in orders if o.get("exchange"))),
          "bundle_lines_with_remarks": dict(Counter(it["product_id"] for o in orders if o.get("remarks") for it in o["items"][:1] if it["product_id"].startswith("B"))),
          "bundle_lines": dict(Counter(it["product_id"] for o in paid for it in o["items"] if it["product_id"].startswith("B"))),
          "reviews": len(reviews), "review_ratings": dict(Counter(r["rating"] for r in reviews))}
    keys = Counter()
    for p in plan:
        for a in p["labels"]["asks"]:
            keys[a["key"]] += 1
    st["asks_by_key"] = dict(keys.most_common())
    sw = ("colour_swap", "fit_swap", "warmth_swap")
    st["bundle_change_share_by_week"] = {w: round(sum(c[t] for t in sw) / sum(c.values()), 3) for w, c in sorted(by_week.items())}
    return st

# ---------------------------------------------------------------------------
# --sync: align chat-linked orders with the assembled chat text, then rebuild events
# ---------------------------------------------------------------------------
ORDERED_RX = re.compile(r"(dah order|done order|siap order|sudah order|dah buat order|already order|ordered|just order|placed (the |my |an )?order|order(ed)? (dah|siap|done)|dah bayar|sudah bayar|siap bayar|dah checkout|checked out|\bpaid\b|payment (done|made|sent)|done pay|done payment|dah transfer|transferred|settled|\bdone\b\\s*(✅|👍|!|$)|^done|^siap|已下单|已经下单|付了|买了)", re.I | re.M)
STAFF_CONFIRM_RX = re.compile(r"(order (received|confirmed)|received (your|the) order|got your order|dah terima order|order (dah )?masuk|payment received|received (the )?payment|bayaran (dah )?(diterima|masuk)|thank(s| you) for (your )?(order|ordering|purchase)|terima kasih (atas|sebab) order)", re.I)
LINK_RX = re.compile(r"(payment link|link (for|untuk)|top[- ]?up link|link bayaran|link here|\[link)", re.I)

def sync():
    orders_doc = json.load(open(os.path.join(ROOT, "packs", PACK, "orders.json")))
    orders = {o["id"]: o for o in orders_doc["orders"]}
    threads = {t["id"]: t for t in json.load(open(os.path.join(ROOT, "packs", PACK, "enquiries.json")))["threads"]}
    plan = json.load(open(os.path.join(ROOT, "_build", PACK, "plan.json")))
    moved = 0
    for p in plan:
        if p["outcome"] not in ORDERED or not p.get("linked_order_id") or p["id"] not in threads:
            continue
        o = orders[p["linked_order_id"]]
        msgs = threads[p["id"]]["messages"]
        staff_times = [parse(m["at"]) for m in msgs if m["from"] == "staff" and m.get("kind") != "away_message"]
        first_staff = staff_times[0] if staff_times else parse(msgs[0]["at"])
        claim = None
        for m in msgs:
            if m.get("kind") in ("prefill", "away_message") or parse(m["at"]) <= first_staff:
                continue
            if (m["from"] == "customer" and ORDERED_RX.search(m["text"])) or (m["from"] == "staff" and STAFF_CONFIRM_RX.search(m["text"])):
                claim = parse(m["at"]); break
        old = parse(o["placed_at"])
        if claim:
            new = claim - timedelta(seconds=random.Random(p["id"]).randint(40, 300))
            new = max(new, first_staff + timedelta(seconds=30))
        else:
            last = parse(msgs[-1]["at"])
            new = max(old, last + timedelta(minutes=random.Random(p["id"]).randint(2, 40))) if old < last else old
        shift = new - old
        o["placed_at"] = iso(new)
        for k, v in list(o.get("timeline", {}).items()):
            if k in ("paid_at", "payment_failed_at"):
                o["timeline"][k] = iso(parse(v) + shift)
        # top-ups: paid after the staff message with the link, before the customer says it's paid
        link_t = next((parse(m["at"]) for m in msgs if m["from"] == "staff" and LINK_RX.search(m["text"]) and parse(m["at"]) >= new - timedelta(hours=12)), None)
        for a in o.get("adjustments", []):
            if not a.get("paid_at"):
                continue
            base = max(new, link_t) if link_t else new
            paid_claim = next((parse(m["at"]) for m in msgs if m["from"] == "customer" and parse(m["at"]) > base and re.search(r"(paid|bayar|transfer|done|settled|siap)", m["text"], re.I)), None)
            t = paid_claim - timedelta(seconds=random.Random(p["id"] + "a").randint(30, 200)) if paid_claim else base + timedelta(minutes=random.Random(p["id"] + "b").randint(4, 40))
            a["paid_at"] = iso(max(t, base + timedelta(seconds=30)))
        # keep dispatch/delivery consistent with the new time
        tl = o.get("timeline", {})
        if tl.get("dispatched_at"):
            if o["shipping_method"] == "express":
                if parse(tl["dispatched_at"]) < new + timedelta(minutes=20):
                    tl["dispatched_at"] = iso(new + timedelta(minutes=40)); tl["delivered_at"] = iso(new + timedelta(minutes=150))
            else:
                dd, lo, hi = arrival_range(new, o["ship_to"]["state"])
                if parse(tl["dispatched_at"]).date() < dd or parse(tl["dispatched_at"]) < new + timedelta(minutes=20):
                    tl["dispatched_at"] = iso(at(dd, 16, 30) if dd != new.date() else max(new + timedelta(minutes=40), at(dd, 16, 0)))
                if tl.get("delivered_at") and parse(tl["delivered_at"]).date() < lo:
                    tl["delivered_at"] = iso(at(lo, 15, 0))
                if parse(tl["dispatched_at"]).date() > END:
                    tl.pop("dispatched_at", None); tl.pop("delivered_at", None)
                    if o["status"] in ("shipped", "delivered"): o["status"] = "processing"
                elif tl.get("delivered_at") and parse(tl["delivered_at"]).date() > END:
                    tl.pop("delivered_at", None)
                    if o["status"] == "delivered": o["status"] = "shipped"
        if tl.get("ready_for_pickup_at") and parse(tl["ready_for_pickup_at"]) < new:
            tl["ready_for_pickup_at"] = iso(new + timedelta(minutes=90))
            if tl.get("collected_at") and parse(tl["collected_at"]) < parse(tl["ready_for_pickup_at"]):
                tl["collected_at"] = iso(parse(tl["ready_for_pickup_at"]) + timedelta(hours=2))
        moved += 1
    orders_doc["orders"].sort(key=lambda o: o["placed_at"])
    dump(os.path.join(ROOT, "packs", PACK, "orders.json"), orders_doc)
    site, rows, stock = build_events(random.Random(SEED + 11), orders_doc["orders"], plan)
    write_events(site, rows, stock)
    print(json.dumps({"orders_moved_to_match_chats": moved, "reviews_assembled": assemble_reviews()}))

def write_events(site, rows, stock):
    dump(os.path.join(ROOT, "packs", PACK, "events.json"), {
        "store_id": PACK, "granularity": "day", "timezone": "Asia/Kuala_Lumpur",
        "definitions": {
            "sessions": "Website visits that day.", "product_page_views / views": "Website product page views.",
            "chat_opens": "Times the website chat widget or 'Chat on WhatsApp' button was opened from that page (whether or not a message was sent).",
            "add_to_cart": "Website add-to-cart clicks for that product.", "sessions_with_add_to_cart": "Website sessions that added anything to the cart.",
            "checkouts_started": "Website sessions that reached checkout.", "website_orders": "Paid website and WhatsApp (payment-link) orders by the date placed.",
            "orders_containing / units_sold": "Website + WhatsApp orders with at least one of that product, and units sold.",
            "marketplace_orders": "Paid marketplace-store orders (the marketplace's own funnel is not available).",
            "stock_flags": "Variants that could not be bought, with dates."},
        "site_daily": site, "product_daily": rows, "stock_flags": stock})


# ---------------------------------------------------------------------------
# shopper brief (for the blinded persona writer) and review batches
# ---------------------------------------------------------------------------
TOPIC_NAMES = {"colour_swap": "wants different colours in the Thermal Duo", "fit_swap": "wants a different leggings style or socks in the Legs Warm Set",
               "warmth_swap": "wants different warmth grades in the Layer Duo", "warmth_advice": "asks which warmth grade to buy for a destination",
               "size_advice": "asks which size to buy", "delivery_flight": "asks if delivery will arrive before their flight", "order_status": "asks where their parcel is",
               "cancel_change": "wants to cancel or change a paid order", "exchange": "asks about exchanges or returns", "material_care": "asks about fabric, wool or washing",
               "jacket_specs": "asks about the jackets (waterproof, warmth, packing)", "demand_gap": "asks for products the shop doesn't sell",
               "findability": "can't find an item the shop does sell", "bundle_request": "asks for a couple/family set or combo price", "promo": "asks about a sale or code",
               "payment_issue": "had a payment problem", "restock": "wants a sold-out variant", "hand_warmers": "asks about hand warmers", "group_order": "group or company order", "misc": "other"}

def shopper_brief(plan, orders):
    tc = Counter(p["labels"]["topic"] for p in plan); tot = sum(tc.values())
    paid = [o for o in orders if o["status"] != "payment_failed"]
    def lines(pid):
        return [it for o in paid for it in o["items"] if it["product_id"] == pid]
    def changed(it):
        return it.get("contents") and it["contents"] != [dict(s, colour=(it["selections"].get("colour", "black") if s.get("colour") == "<chosen>" else s.get("colour"))) if "colour" in s else s for s in PROD[it["product_id"]]["components"]["slots"]]
    b01 = lines("B01"); b02 = lines("B02"); b03 = lines("B03")
    pairs = Counter(); fits = Counter(); grades = Counter()
    for p in plan:
        lab = p["labels"]
        if lab["topic"] == "colour_swap":
            pairs["+".join(sorted(s["to"] for s in lab["swaps"]))] += 1
        if lab["topic"] == "fit_swap":
            fits[",".join(sorted({s["to"] for s in lab["swaps"]}))] += 1
        if lab["topic"] == "warmth_swap":
            grades["+".join(s["to"] for s in lab["swaps"])] += 1
    dests = Counter((p["labels"].get("trip") or p.get("hook") or {}).get("destination") for p in plan if (p["labels"].get("trip") or p.get("hook")))
    sa = [p for p in plan if p["labels"]["topic"] == "size_advice"]
    return {"store_id": PACK,
            "source": "Derived from orders.json and the customer chats (topic shares). Contains no information about planned store changes.",
            "what_customers_ask_about": {TOPIC_NAMES.get(k, k): round(v / tot, 3) for k, v in tc.most_common()},
            "orders": {"count": len(paid), "average_order_value_myr": round(sum(o["total"] for o in paid) / len(paid), 2),
                       "by_channel": dict(Counter(o["channel"] for o in paid))},
            "bundles": {"share_of_orders_with_a_bundle": round(sum(1 for o in paid if any(i["product_id"].startswith("B") for i in o["items"])) / len(paid), 3),
                        "thermal_duo_lines": len(b01), "thermal_duo_lines_packed_differently_from_default": sum(1 for it in b01 if changed(it)),
                        "legs_set_lines": len(b02), "legs_set_lines_packed_differently_from_default": sum(1 for it in b02 if changed(it)),
                        "layer_duo_lines": len(b03), "layer_duo_lines_packed_differently_from_default": sum(1 for it in b03 if changed(it)),
                        "colour_combinations_customers_asked_for_in_the_duo": dict(pairs.most_common()),
                        "legs_set_changes_customers_asked_for": dict(fits.most_common()),
                        "layer_duo_grade_combinations_customers_asked_for": dict(grades.most_common()),
                        "note": "Held-out shopper goals must use combinations that are NOT in these lists."},
            "destinations_mentioned": dict(dests.most_common()),
            "size_questions": {"by_product": dict(Counter(p["labels"]["products"][0] for p in sa).most_common()),
                               "how_they_describe_themselves": dict(Counter(p["labels"].get("info_given") for p in sa).most_common())},
            "ship_to_states": dict(Counter(o["ship_to"]["state"] for o in paid).most_common()),
            "shipping_methods": dict(Counter(o["shipping_method"] for o in paid))}

def review_batches(reviews, n=90):
    bdir = os.path.join(ROOT, "_build", PACK, "review_batches")
    os.makedirs(bdir, exist_ok=True)
    os.makedirs(os.path.join(ROOT, "_build", PACK, "reviews_written"), exist_ok=True)
    for f in os.listdir(bdir):
        os.remove(os.path.join(bdir, f))
    out = []
    for i in range(0, len(reviews), n):
        name = f"reviews_b{i // n + 1:02d}"
        dump(os.path.join(bdir, name + ".json"), reviews[i:i + n])
        out.append(name)
    return out

def assemble_reviews():
    plan = json.load(open(os.path.join(ROOT, "_build", PACK, "reviews_plan.json")))
    written = {}
    wdir = os.path.join(ROOT, "_build", PACK, "reviews_written")
    for f in sorted(os.listdir(wdir)) if os.path.isdir(wdir) else []:
        for r in json.load(open(os.path.join(wdir, f))):
            written[r["id"]] = r["text"]
    orders = {o["id"]: o for o in json.load(open(os.path.join(ROOT, "packs", PACK, "orders.json")))["orders"]}
    out = []
    for r in plan:
        if r["id"] not in written:
            continue
        tl = orders[r["order_id"]].get("timeline", {})
        dl = tl.get("delivered_at") or tl.get("collected_at")
        if not dl:
            continue
        posted = max(parse(r["posted_at"]), parse(dl) + timedelta(hours=6))
        if posted.date() > END:
            continue
        out.append({"id": r["id"], "order_id": r["order_id"], "product_id": r["product_id"], "channel": r["channel"], "posted_at": iso(posted),
                    "rating": r["rating"], "author": r["customer_display_name"], "text": written[r["id"]]})
    dump(os.path.join(ROOT, "packs", PACK, "reviews.json"), {"store_id": PACK, "count": len(out),
         "note": "Product reviews left after delivery on the website and the marketplace store. Linked to orders.json by order_id.", "reviews": out})
    return len(out), len(plan)

# ---------------------------------------------------------------------------
def main():
    rng = random.Random(SEED)
    customers = make_customers(rng, 9000)
    plan = plan_chats(rng, customers)
    orders = plan_orders(random.Random(SEED + 1), plan, customers)
    print("itchy exchanges relabelled (no wool in order):", fix_exchange_reasons(orders, plan))
    print("chat-linked order notes aligned with what was packed:", align_chat_remarks(orders, plan))
    print("bundle stock fixes, payment_failed fixes:", fix_bundle_stock_and_failed(orders))
    by_id = {o["id"]: o for o in orders}
    for p in plan:
        p["order"] = order_summary([by_id[i] for i in p["linked_order_ids"]])
    reviews = plan_reviews(random.Random(SEED + 3), orders, customers)
    site, rows, stock = build_events(random.Random(SEED + 11), orders, plan)
    used = {p["customer_id"] for p in plan} | {o["customer_id"] for o in orders}
    bdir = os.path.join(ROOT, "_build", PACK)
    dump(os.path.join(bdir, "plan.json"), plan)
    dump(os.path.join(bdir, "customers.json"), [c for c in customers if c["id"] in used])
    dump(os.path.join(bdir, "reviews_plan.json"), reviews)
    dump(os.path.join(bdir, "shopper_brief.json"), shopper_brief(plan, orders))
    print("review batches:", review_batches(reviews))
    dump(os.path.join(ROOT, "packs", PACK, "orders.json"), {"store_id": PACK, "currency": "MYR",
         "note": "All sales channels (website, marketplace store, WhatsApp payment-link orders), sorted by placed_at. Includes a few orders placed before the window that chats in the window refer to. Status 'payment_failed' orders were never paid. Bundle lines carry `contents` (what was actually packed); `remarks` are the buyer's order notes; `adjustments` are top-ups paid by a separate payment link.",
         "count": len(orders), "orders": orders})
    write_events(site, rows, stock)
    tdir = os.path.join(ROOT, "_truth", PACK)
    dump(os.path.join(tdir, "topic_spec.json"), {k: {"category": v[0], "key": v[1], "weekly_counts": v[2], "base_preventable_probability": v[3]} for k, v in TOPICS.items()})
    st = stats(plan, orders, reviews)
    dump(os.path.join(tdir, "plan_stats.json"), st)
    dump(os.path.join(tdir, "effects.json"), EFFECTS)
    dump(os.path.join(tdir, "resolution_matchers.json"), MATCHERS)
    print(json.dumps({k: st[k] for k in ("threads", "per_week_total", "paid_orders", "orders_by_channel", "aov_myr", "orders_per_week", "reviews", "with_secondary")}, indent=1))
    print(json.dumps({"outcomes": st["outcomes"], "cancellations": st["cancellations"], "exchanges": st["exchanges"], "status": st["order_status"]}, indent=1))

if __name__ == "__main__":
    if "--sync" in sys.argv:
        sync()
    else:
        main()
