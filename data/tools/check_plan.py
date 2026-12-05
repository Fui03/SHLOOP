#!/usr/bin/env python3
"""Invariant checks on the planner output (plan, orders, events). Run after build_plan.py.

  python3 -I data/tools/check_plan.py      -> prints failures per check, exits 1 if any
"""
import json, os, sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def J(*p): return json.load(open(os.path.join(ROOT, *p)))
def P(s): return datetime.fromisoformat(s[:19])
def D(s): return date.fromisoformat(s)

fails = defaultdict(list)
def bad(check, msg):
    fails[check].append(msg)

ORDERED = ("ordered", "ordered_with_swap", "ordered_default", "ordered_other")
WHOLE = {"P03", "P04", "P05", "P06", "P07", "P08"}

# ---------------- cake ----------------
plan = J("_build", "cake", "plan.json")
orders = {o["id"]: o for o in J("packs", "cake", "orders.json")["orders"]}
ev = J("packs", "cake", "events.json")
cat = J("packs", "cake", "catalog.json")
pol = {p["id"]: p for p in J("packs", "cake", "policies.json")["policies"]}
stats = J("_truth", "cake", "plan_stats.json")
sold = stats["pistachio_sold_out_days"]
ALLERG = {p["id"]: set(p["attributes"]["allergens"]["contains"]) for p in cat["products"]}
ZA = set(pol["POL-DELIVERY-ZONES"]["facts"]["zone_a"]["areas"]); ZB = set(pol["POL-DELIVERY-ZONES"]["facts"]["zone_b"]["areas"])
END = date(2026, 11, 29); START = date(2026, 10, 19)

for o in orders.values():
    f = o["fulfilment"]; fd = D(f["date"]); pl = P(o["placed_at"])
    if fd.weekday() == 0:
        bad("no_monday_fulfilment", f'{o["id"]} {fd}')
    whole = any(i["product_id"] in WHOLE for i in o["items"])
    if whole:
        need = pl.date() + timedelta(days=2 if pl.hour < 14 else 3)
        if fd < need:
            bad("whole_cake_notice", f'{o["id"]} placed {o["placed_at"]} fulfil {fd}')
    elif fd == pl.date() and (pl.hour >= 14 or pl.weekday() == 0):
        bad("same_day_cutoff", f'{o["id"]} placed {o["placed_at"]} fulfil {fd}')
    if fd < pl.date():
        bad("fulfil_before_placed", o["id"])
    if any(i["product_id"] == "P08" for i in o["items"]):
        if pl.date() < date(2026, 11, 2): bad("p08_before_launch", o["id"])
        if fd < date(2026, 11, 5): bad("p08_fulfil_before_5nov", o["id"])
    if f["method"] == "delivery":
        zone = "A" if f["area"] in ZA else ("B" if f["area"] in ZB else None)
        if zone != f["zone"]: bad("zone_mismatch", f'{o["id"]} {f["area"]} {f["zone"]}')
        promo = date(2026, 11, 9) <= pl.date() <= date(2026, 11, 15) and o["subtotal"] >= 111
        exp = (0.0 if (o["subtotal"] >= 150 or promo) else 10.0) if zone == "A" else 18.0
        if abs(o["delivery_fee"] - exp) > 0.001: bad("delivery_fee", f'{o["id"]} {o["delivery_fee"]} vs {exp}')
        if not f["slot"]: bad("slot_missing", o["id"])
    else:
        if o["delivery_fee"] != 0: bad("pickup_fee", o["id"])
    tot = round(o["subtotal"] + o["delivery_fee"] + o["adjustments_total"], 2)
    if abs(tot - o["total"]) > 0.01: bad("total", o["id"])
    for it in o["items"]:
        if it["product_id"] == "P01":
            c = it.get("contents", [])
            if len(c) != 6: bad("box_contents", o["id"])
            if any(x in ("durian_musang_king", "pistachio_kunafa") for x in c): bad("box_forbidden_flavour", o["id"])

p08 = Counter(o["placed_at"][:10] for o in orders.values() for i in o["items"] if i["product_id"] == "P08")
for d, n in p08.items():
    if n > 15: bad("p08_daily_limit", f"{d} {n}")
bake = Counter()
for o in orders.values():
    if o["status"] in ("refunded", "cancelled_refunded", "payment_failed"):
        continue
    bake[o["fulfilment"]["date"]] += sum(i["quantity"] for i in o["items"] if i["product_id"] == "P08")
for d, n in bake.items():
    if n > 15: bad("p08_bake_capacity", f"{d} {n}")
for d, t in sold.items():
    if p08[d] != 15: bad("p08_sold_out_days_have_15", f"{d} {p08[d]}")
    last = max(o["placed_at"] for o in orders.values() if o["placed_at"][:10] == d and any(i["product_id"] == "P08" for i in o["items"]))
    if last[11:16] > t: bad("p08_order_after_sold_out", f"{d} last {last} sold_out {t}")

last_thread = {}
for p in plan:
    lab = p["labels"]; st = P(p["started_at"]); fr = P(p["first_reply_at"])
    if fr <= st: bad("first_reply_after_start", p["id"])
    if not (START <= st.date() <= END): bad("thread_in_window", p["id"])
    if st.date() < date(2026, 11, 2) and ("P08" in lab["products"] or p["entry_point"].get("product_id") == "P08"):
        bad("p08_mentioned_before_launch", p["id"])
    if lab["topic"] in ("swap_request", "swap_durian") and not lab.get("swaps"): bad("swap_labels", p["id"])
    if lab["topic"] in ("halal", "order_change") and not lab.get("staff_variant"): bad("staff_variant", p["id"])
    if lab["topic"] == "order_change" and lab["sub"] not in ("cancel_refund", "double_order") and lab["staff_variant"].startswith("C"): bad("staff_variant_by_sub", p["id"])
    if any(a["key"].endswith("*") for a in lab["asks"]): bad("wildcard_key", p["id"])
    if lab["topic"] == "sold_out":
        t = sold.get(p["date"])
        if not t or p["started_at"][11:16] < t: bad("sold_out_chat_timing", f'{p["id"]} {p["started_at"]} {t}')
    c = p["customer_id"]
    if c in last_thread and (st - last_thread[c]).total_seconds() < 86400:
        bad("same_customer_24h", f'{p["id"]} {c}')
    last_thread[c] = st
    ol = [orders[i] for i in p.get("linked_order_ids", [])]
    if p["outcome"] in ORDERED:
        if len(ol) != 1: bad("ordered_has_one_order", p["id"]); continue
        o = ol[0]
        if P(o["placed_at"]) < fr: bad("order_after_first_reply", f'{p["id"]} {o["placed_at"]} < {p["first_reply_at"]}')
        if D(o["placed_at"][:10]) > END: bad("order_in_window", p["id"])
        if lab["topic"] == "delivery_area" and lab.get("zone") == "out" and o["fulfilment"]["method"] != "self_pickup": bad("out_of_zone_pickup", p["id"])
        if lab["topic"] == "same_day" and lab["sub"] == "today_delivery" and p["outcome"] == "ordered":
            if o["fulfilment"]["date"] != o["placed_at"][:10] or P(o["placed_at"]).hour >= 14: bad("today_delivery_same_day", p["id"])
        if lab["topic"] == "allergens" and lab["sub"] in ("pistachio_nut_trace", "which_no_nuts_kid", "slice_box_nuts"):
            if any("tree_nuts" in ALLERG[i["product_id"]] for i in o["items"]): bad("allergen_safe_order", p["id"])
        if lab["topic"] == "allergens" and lab["sub"] == "coconut_allergy":
            if any("coconut" in ALLERG[i["product_id"]] for i in o["items"]): bad("allergen_safe_order", p["id"])
        if p["outcome"] == "ordered_with_swap":
            box = [i for i in o["items"] if i["product_id"] == "P01"]
            if not box or box[0]["contents"] == ["chocolate_fudge", "burnt_cheesecake", "red_velvet", "pandan_gula_melaka", "matcha_azuki", "lotus_biscoff"]:
                bad("swap_order_has_swap", p["id"])
        if lab["topic"] == "findability":
            need = {"single_slice": "P02", "message_plaque": "P13", "party_pack": "P14"}[lab["findability_item"]]
            if not any(i["product_id"] == need for i in o["items"]): bad("findability_item_in_order", p["id"])
    elif p["outcome"] == "post_purchase":
        if not ol: bad("post_purchase_has_order", p["id"]); continue
        o = ol[0]
        if P(o["placed_at"]) >= st: bad("post_purchase_order_before_chat", f'{p["id"]} {o["placed_at"]} >= {p["started_at"]}')
        if lab["topic"] == "order_change" and D(o["fulfilment"]["date"]) <= st.date(): bad("order_change_upcoming", p["id"])
        if lab["topic"] == "order_status":
            m = o["fulfilment"]["method"]
            if lab["sub"] == "pickup_ready" and m != "self_pickup": bad("status_method", p["id"])
            if lab["sub"] in ("where_is_my_order", "rider_late", "damaged_on_arrival") and m != "delivery": bad("status_method", p["id"])
            if lab["sub"] != "no_confirmation" and o["fulfilment"]["date"] != p["date"]: bad("status_fulfil_today", p["id"])
            if lab["sub"] == "rider_late":
                end_h = int(o["fulfilment"]["slot"].split("-")[1][:2])
                if st.hour + st.minute / 60 < end_h: bad("rider_late_after_slot", p["id"])
        if lab["topic"] == "payment_issue" and o["status"] != "payment_failed": bad("payment_failed_status", p["id"])
        if lab["topic"] == "order_change" and lab["sub"] == "double_order" and len(ol) != 2: bad("double_order_two_orders", p["id"])
        if lab["topic"] == "delivery_fee" and (o["fulfilment"]["method"] != "delivery"): bad("fee_complaint_delivery", p["id"])
    if lab["topic"] == "delivery_fee" and lab["sub"] == "promo_ended" and st.date() < date(2026, 11, 16): bad("promo_ended_date", p["id"])
    if lab["topic"] == "delivery_fee" and lab["sub"] in ("zone_b_expensive", "free_threshold_zone_b") and lab["zone"] != "B": bad("fee_zone", p["id"])

# events
paid_by_day = Counter(o["placed_at"][:10] for o in orders.values() if o["status"] != "payment_failed")
chats = Counter((p["date"], p["entry_point"].get("product_id")) for p in plan if p["entry_point"].get("product_id") and p["channel"] != "instagram")
for r in ev["site_daily"]:
    if r["orders"] != paid_by_day[r["date"]]: bad("site_orders", r["date"])
    if not (r["sessions"] >= r["sessions_with_add_to_cart"] >= r["checkouts_started"] >= r["orders"]): bad("site_funnel", r["date"])
rows = {(r["date"], r["product_id"]): r for r in ev["product_daily"]}
for (d, pid), n in chats.items():
    r = rows.get((d, pid))
    if not r: bad("chat_product_row", f"{d} {pid}")
    elif r["chat_opens"] < n: bad("chat_opens_ge_threads", f"{d} {pid}")
for r in ev["product_daily"]:
    if r["orders_containing"] > r["add_to_cart"]: bad("atc_ge_orders", f'{r["date"]} {r["product_id"]}')
    if r["product_id"] not in ("P11", "P12", "P13", "P14") and r["add_to_cart"] > r["views"]: bad("views_ge_atc", f'{r["date"]} {r["product_id"]}')
    if r["product_id"] == "P08":
        if (r["sold_out_at"] is not None) != (r["date"] in sold): bad("sold_out_at", r["date"])

# ---------------- clothing ----------------
cplan = J("_build", "clothing", "plan.json")
corders = {o["id"]: o for o in J("packs", "clothing", "orders.json")["orders"]}
ccat = J("packs", "clothing", "catalog.json")
CP = {p["id"]: p for p in ccat["products"]}
chart = {s: {k: tuple(float(x) for x in v[k].replace("–", "-").split("-")) for k in ("bust", "waist", "hip", "approx_weight_kg")} for s, v in ccat["size_chart"]["body_measurements"].items()}
for o in corders.values():
    east = o["ship_to_state"] in ("Sabah", "Sarawak", "Labuan")
    after = o["subtotal"] - o["discount"]
    exp = 15.0 if east else (0.0 if after >= 150 else 8.0)
    if abs(o["shipping_fee"] - exp) > 0.01: bad("cl_shipping_fee", o["id"])
    for it in o["items"]:
        toks = CP[it["product_id"]]["stock"].get("unavailable_tokens", [])
        rs = CP[it["product_id"]]["stock"].get("restock", {})
        for t in toks:
            parts = dict(x.split(":") for x in t.split("+"))
            if all(it["selections"].get(k) == v for k, v in parts.items()) and not (t in rs and o["placed_at"][:10] >= rs[t]):
                bad("cl_out_of_stock_sold", f'{o["id"]} {t}')
    if o.get("exchange") and o["exchange"]["from_size"] == o["exchange"]["to_size"]: bad("cl_exchange_same", o["id"])
for p in cplan:
    lab = p["labels"]; st = P(p["started_at"]); fr = P(p["first_reply_at"])
    ol = [corders[i] for i in p.get("linked_order_ids", [])]
    if p["outcome"] in ORDERED:
        if not ol or P(ol[0]["placed_at"]) < fr: bad("cl_order_after_reply", p["id"])
        elif ol[0]["placed_at"][:10] > "2026-11-29": bad("cl_order_in_window", p["id"])
        if lab["topic"] == "size_advice" and ol and ol[0]["items"][0]["selections"]["size"] != lab["correct_size"]: bad("cl_ordered_correct_size", p["id"])
    if p["outcome"] == "post_purchase" and (not ol or P(ol[0]["placed_at"]) >= st): bad("cl_post_purchase_order", p["id"])
    if lab["topic"] == "size_advice" and lab["info_given"] == "measurements":
        import re
        m = re.search(r"bust ([\d.]+)", p["brief"]); b = float(m.group(1))
        in_bands = [s for s, v in chart.items() if v["bust"][0] <= b <= v["bust"][1]]
        if lab["between_sizes"] and in_bands: bad("cl_between_really_between", f'{p["id"]} bust {b} in {in_bands}')
        if not lab["between_sizes"] and in_bands != [lab["body_size"]]: bad("cl_body_size_matches", f'{p["id"]} bust {b} {in_bands} vs {lab["body_size"]}')
    if lab["topic"] == "shipping" and lab["sub"] == "east_malaysia" and ol and ol[0]["ship_to_state"] not in ("Sabah", "Sarawak", "Labuan"): bad("cl_east_state", p["id"])
    if lab["topic"] == "promo" and st.date() < date(2026, 11, 27): bad("cl_promo_date", p["id"])

total = sum(len(v) for v in fails.values())
for k, v in sorted(fails.items()):
    print(f"FAIL {k}: {len(v)}  e.g. {v[:4]}")
print(f"{total} failures; {len(fails)} failing check types")
sys.exit(1 if total else 0)
