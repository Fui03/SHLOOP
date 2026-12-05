#!/usr/bin/env python3
"""Invariant checks for the winter pack (orders, events, plan, reviews). Prints failures and a summary.

Usage: python3 -I tools/check_winter.py
"""
import json, os, sys
from collections import Counter, defaultdict
from datetime import datetime, date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_winter as B  # noqa: E402

ROOT = B.ROOT
fails = []
def fail(kind, oid, msg):
    fails.append((kind, oid, msg))

orders = json.load(open(os.path.join(ROOT, "packs", "winter", "orders.json")))["orders"]
plan = json.load(open(os.path.join(ROOT, "_build", "winter", "plan.json")))
events = json.load(open(os.path.join(ROOT, "packs", "winter", "events.json")))
P = lambda s: datetime.fromisoformat(s[:19])

ids = [o["id"] for o in orders]
if len(ids) != len(set(ids)):
    fail("ids", None, "duplicate order ids")

for o in orders:
    oid = o["id"]
    placed = P(o["placed_at"])
    sub = round(sum(i["unit_price"] * i["quantity"] for i in o["items"]), 2)
    if abs(sub - o["subtotal"]) > 0.01:
        fail("subtotal", oid, f"{sub} != {o['subtotal']}")
    after = o["subtotal"] - o["discount"]
    if abs(round(after + o["shipping_fee"], 2) - o["total"]) > 0.01:
        fail("total", oid, "total != subtotal - discount + shipping")
    # prices
    for it in o["items"]:
        p = B.PROD[it["product_id"]]
        exp = p["attributes"].get("grade_prices", {}).get(it["selections"].get("grade"), p["base_price"])
        if abs(exp - it["unit_price"]) > 0.001:
            fail("price", oid, f'{it["product_id"]} {it["selections"]} unit {it["unit_price"]} != {exp}')
        if it["selections"].get("grade") == "ultra":
            fail("stock_ultra", oid, "ultra grade sold")
        if it["product_id"] in ("W01",) and not B.stock_ok("W01", placed.date(), size=it["selections"].get("size"), colour=it["selections"].get("colour")):
            fail("stock", oid, f'W01 {it["selections"]} unavailable on {placed.date()}')
        if it["product_id"] == "W04" and not B.stock_ok("W04", placed.date(), size=it["selections"].get("size"), colour=it["selections"].get("colour")):
            fail("stock", oid, f'W04 {it["selections"]} unavailable')
        if it["product_id"] == "W14" and not B.stock_ok("W14", placed.date(), size=it["selections"].get("size"), colour=it["selections"].get("colour")):
            fail("stock", oid, f'W14 {it["selections"]} unavailable')
        for c in it.get("contents") or []:
            if c.get("grade") == "ultra":
                fail("stock_ultra", oid, "ultra packed in bundle")
            if c.get("slot") == "leggings" and not B.stock_ok("W04", placed.date(), size=it["selections"].get("size") or it["selections"].get("leggings_size"), colour=c.get("colour")):
                fail("stock", oid, f"leggings {c.get('colour')} packed while unavailable")
            if c.get("product_id") == "W01" and c.get("colour") == "beige" and not B.stock_ok("W01", placed.date(), size=it["selections"].get("size"), colour="beige"):
                fail("stock", oid, f"beige packed in size {it['selections'].get('size')} while sold out")
    # shipping fee
    if o["channel"] != "marketplace":
        exp_fee = B.ship_fee(after, o["ship_to"]["state"], o["shipping_method"], o["ship_to"], promo_free_west=(o.get("discount_code") == "KABUS11"))
        if abs(exp_fee - o["shipping_fee"]) > 0.001:
            fail("shipping_fee", oid, f'{o["shipping_fee"]} != {exp_fee}')
    if o["shipping_method"] == "express":
        if o["channel"] == "marketplace" or not B.express_zone(o["ship_to"]):
            fail("express_zone", oid, "express outside Klang Valley or on marketplace")
    # promo validity
    if o.get("discount_code") == "KABUS11" and not (date(2026, 11, 11) <= placed.date() <= date(2026, 11, 13) and o["subtotal"] >= 100):
        fail("promo", oid, "KABUS11 outside rules")
    if o.get("discount_code") == "BLACKFRIDAY (auto)" and not (date(2026, 11, 27) <= placed.date() <= date(2026, 11, 30)):
        fail("promo", oid, "BF outside dates")
    # timeline order
    tl = o.get("timeline") or {}
    seq = [k for k in ("paid_at", "dispatched_at", "delivered_at") if k in tl]
    for a, b in zip(seq, seq[1:]):
        if P(tl[a]) > P(tl[b]):
            fail("timeline", oid, f"{a} after {b}")
    if "paid_at" in tl and P(tl["paid_at"]) < placed:
        fail("timeline", oid, "paid before placed")
    if tl.get("dispatched_at") and o["shipping_method"] == "standard":
        dd = P(tl["dispatched_at"]).date()
        if dd.weekday() == 6 or dd in B.DEEPAVALI:
            fail("dispatch_day", oid, f"dispatched on {dd} (Sunday/holiday)")
        if dd < B.dispatch_date(placed):
            fail("dispatch_cutoff", oid, f"dispatched {dd} before allowed {B.dispatch_date(placed)}")
    if tl.get("delivered_at") and P(tl["delivered_at"]).date() > B.END:
        fail("window", oid, "delivered after window end")
    # status consistency
    st = o["status"]
    if st == "delivered" and not tl.get("delivered_at"):
        fail("status", oid, "delivered without delivered_at")
    if st == "shipped" and (not tl.get("dispatched_at") or tl.get("delivered_at")):
        fail("status", oid, "shipped inconsistent")
    if st == "payment_failed" and (o.get("total_paid", 0) or "payment_failed_at" not in tl or P(tl["payment_failed_at"]) < placed):
        fail("payment_failed", oid, "payment_failed record inconsistent")
    if st.startswith("cancelled") and not o.get("cancellation"):
        fail("status", oid, "cancelled without cancellation record")
    if o.get("exchange") and not (tl.get("delivered_at") or tl.get("collected_at")):
        fail("exchange", oid, "exchange without delivery")
    if o.get("exchange") and P(o["exchange"]["requested_at"]) < P(tl.get("delivered_at") or tl.get("collected_at")):
        fail("exchange", oid, "exchange requested before delivery")
    for a in o.get("adjustments", []):
        if a.get("paid_at") and P(a["paid_at"]) < placed:
            fail("adjustment", oid, "top-up paid before order")

# chat-linked orders vs chat time
byid = {o["id"]: o for o in orders}
for p in plan:
    for oid in p.get("linked_order_ids", []):
        o = byid[oid]
        if p["outcome"] in B.ORDERED and P(o["placed_at"]) < P(p["first_reply_at"]):
            fail("chat_order_time", oid, f"{p['id']}: order placed before the first staff reply")
        if p["outcome"] == "post_purchase" and P(o["placed_at"]) > P(p["started_at"]) and p["labels"]["topic"] != "payment_issue":
            fail("chat_order_time", oid, f"{p['id']}: post-purchase chat before the order")
    if p["labels"]["topic"] == "size_advice" and p["outcome"] in B.ORDERED and p.get("linked_order_ids"):
        o = byid[p["linked_order_ids"][0]]
        cs = p["labels"].get("correct_size")
        sel = o["items"][0]["selections"]
        if cs and cs not in (sel.get("size"), sel.get("leggings_size"), sel.get("top_size")):
            fail("size", o["id"], f"{p['id']}: ordered size {sel} != correct {cs}")

# reviews after delivery
rp = os.path.join(ROOT, "packs", "winter", "reviews.json")
if os.path.exists(rp):
    for r in json.load(open(rp))["reviews"]:
        o = byid[r["order_id"]]; tl = o.get("timeline", {})
        dl = tl.get("delivered_at") or tl.get("collected_at")
        if not dl or P(r["posted_at"]) < P(dl):
            fail("review_time", r["id"], "review before delivery")

# events funnel
for r in events["product_daily"]:
    if not (r["views"] >= r["add_to_cart"] >= r["orders_containing"]):
        fail("funnel", r["date"], f'{r["product_id"]} funnel order broken')
for s in events["site_daily"]:
    if not (s["sessions"] >= s["sessions_with_add_to_cart"] >= s["checkouts_started"] >= s["website_orders"]):
        fail("funnel_site", s["date"], "site funnel order broken")

kinds = Counter(k for k, _, _ in fails)
for k, oid, m in fails[:40]:
    print(f"FAIL {k} {oid}: {m}")
print(f"{len(fails)} failures; {len(kinds)} failing check types {dict(kinds)}")
paid = [o for o in orders if o["status"] != "payment_failed"]
sess = sum(s["sessions"] for s in events["site_daily"]); wo = sum(s["website_orders"] for s in events["site_daily"])
atc = sum(s["sessions_with_add_to_cart"] for s in events["site_daily"]); co = sum(s["checkouts_started"] for s in events["site_daily"])
print(json.dumps({"orders": len(orders), "paid": len(paid), "website_conversion": round(wo / sess, 4), "cart_abandonment": round(1 - wo / atc, 3), "checkout_completion": round(wo / co, 3)}))
