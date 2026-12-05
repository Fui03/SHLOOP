#!/usr/bin/env python3
"""Check the simplified seed (packs/<pack>/seed/) against the contracts and the team doc's assumptions.

  python3 -I tools/check_seed.py [winter|cake|all]

Exits 1 if any hard check fails. Prints the funnel (CTR, CVR, ask rate, revenue) and topic triggers.
"""
import json, os, re, sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOPICS6 = {"product_name_misleading", "product_description_misleading", "policy_misleading", "bundle_offer",
           "bundle_swap", "item_not_found", "none"}
TYPES = {"view", "click", "add_to_cart", "buy", "ask"}
THRESHOLD = 5
# hard: nothing may imply a stock-out or a refund (the Ultra grade "not available yet / launching" is allowed)
STOCK_BAD = re.compile(r"sold ?out|out of stock|restock|re-stock|kehabisan|stok habis|stock habis|habis stok|"
                       r"no more stock|takde stock|tak ada stok|takde stok|next batch|fully booked|daily limit|"
                       r"sells? out|limited to \d+ a day|biji sehari|kalau (ada )?stok|tertakluk (pada )?stok|selagi stok|"
                       r"asalkan (ada )?stok|ikut stok|subject to stock|while stock lasts|stock permitting|if stock allows", re.I)
REFUND_BAD = re.compile(r"refund|store credit|money back|duit balik|cancel (my|the|this) order|cancel order|"
                        r"batalkan (order|pesanan)|exchange (it|the size|size|saiz)|tukar saiz", re.I)


def check(pack):
    S = os.path.join(ROOT, "packs", pack, "seed")
    fails = []
    F = lambda msg: fails.append(msg)
    j = lambda n: json.load(open(os.path.join(S, n)))
    store = j("store.json")
    for k in ("id", "name", "location", "description", "currency"):
        if not store.get(k):
            F(f"store.{k} missing")
    products = j("products.json")["products"]
    P = {p["id"]: p for p in products}
    if len(P) != len(products):
        F("duplicate product ids")
    for p in products:
        for k in ("id", "name", "description", "category", "price"):
            if p.get(k) in (None, ""):
                F(f"{p['id']}.{k} missing")
        for c in p.get("components", []):
            if c["productId"] is not None and c["productId"] not in P:
                F(f"{p['id']} component {c['slot']} -> unknown {c['productId']}")
        for o in p.get("options", []):
            for v in o["values"]:
                if "price" in v and not v["price"] > 0:
                    F(f"{p['id']}.{o['id']}.{v['id']} price {v['price']}")
                if o["id"] == "grade" and v["id"] == "ultra":
                    F(f"{p['id']} lists Ultra Warm (not on sale)")
    policies = j("policies.json")["policies"]
    if len({p["id"] for p in policies}) != len(policies):
        F("duplicate policy ids")
    for p in policies:
        if REFUND_BAD.search(p["text"]) and "don't offer refunds" not in p["text"]:
            F(f"policy {p['id']} mentions refunds")

    enq = j("enquiries.json")["enquiries"]
    labels = {l["enquiryId"]: l for l in json.load(open(os.path.join(ROOT, "_truth", pack, "seed_labels.json")))["labels"]}
    stock_hits, refund_hits = [], []
    for i, e in enumerate(enq, 1):
        if e["id"] != f"eq_{i:04d}":
            F(f"enquiry id {e['id']} out of sequence (expected eq_{i:04d})")
        if e["topic"] is not None:
            F(f"{e['id']} topic is not null")
        if e["id"] not in labels:
            F(f"{e['id']} has no label")
        for pid in e["productIds"]:
            if pid not in P:
                F(f"{e['id']} unknown product {pid}")
        if not e["messages"] or e["messages"][0]["from"] != "customer":
            F(f"{e['id']} does not open with the customer")
        if e["startedAt"] != e["messages"][0]["at"]:
            F(f"{e['id']} startedAt != first message")
        prev = None
        for k, m in enumerate(e["messages"], 1):
            if m["id"] != f"{e['id']}_{k:03d}" or m["enquiryId"] != e["id"] or m["customerId"] != e["customerId"]:
                F(f"{m['id']} id/enquiry/customer mismatch")
            if m["from"] not in ("customer", "staff"):
                F(f"{m['id']} from={m['from']}")
            if not m["text"].strip():
                F(f"{m['id']} empty text")
            if prev and m["at"] < prev:
                F(f"{m['id']} goes back in time")
            prev = m["at"]
            if STOCK_BAD.search(m["text"]):
                stock_hits.append((m["id"], m["text"][:120]))
            if REFUND_BAD.search(m["text"]):
                refund_hits.append((m["id"], m["text"][:120]))
    for mid, txt in stock_hits:
        F(f"stock-out mention {mid}: {txt}")
    for mid, txt in refund_hits:
        F(f"refund mention {mid}: {txt}")
    if len(labels) != len(enq):
        F("labels and enquiries differ in count")
    for l in labels.values():
        if l["topic"] not in TOPICS6:
            F(f"{l['enquiryId']} bad topic {l['topic']}")
    # triggers: distinct customers per (product, topic), customer messages only
    trig = defaultdict(set)
    for e in enq:
        l = labels[e["id"]]
        for pid in (e["productIds"] or [None]):
            trig[(pid, l["topic"])].add(e["customerId"])
    over = {k: len(v) for k, v in trig.items() if len(v) >= THRESHOLD and k[1] != "none"}
    topics_triggering = Counter(k[1] for k in over)
    for t in TOPICS6 - {"none"}:
        if not topics_triggering.get(t):
            F(f"no (product, {t}) pair reaches {THRESHOLD} customers")

    events = [json.loads(x) for x in open(os.path.join(S, "events.jsonl"))]
    enq_ids = {e["id"]: e for e in enq}
    ids = [e["id"] for e in events]
    if ids != [f"hev_{i:06d}" for i in range(1, len(events) + 1)]:
        F("event ids not sequential")
    if [e["at"] for e in events] != sorted(e["at"] for e in events):
        F("events not in time order")
    sess = defaultdict(list)
    for e in events:
        if e["type"] not in TYPES:
            F(f"{e['id']} type {e['type']}")
        if e["personaId"] != "history" or e["source"] != "history" or e["experimentId"] is not None or e["arm"] is not None:
            F(f"{e['id']} history fields wrong")
        if e["productId"] is not None and e["productId"] not in P:
            F(f"{e['id']} unknown product {e['productId']}")
        if e["type"] == "buy" and not e["value"] > 0:
            F(f"{e['id']} buy without value")
        if e["type"] != "buy" and e["value"] != 0:
            F(f"{e['id']} non-buy with value")
        if e["type"] == "ask":
            q = enq_ids.get(e.get("enquiryId"))
            if not q:
                F(f"{e['id']} ask -> unknown enquiry {e.get('enquiryId')}")
            elif q["customerId"] != e["buyerId"] or q["messages"][0]["at"] != e["at"]:
                F(f"{e['id']} ask doesn't match its enquiry's customer/first message")
        sess[e["sessionId"]].append(e)
    window = ("2026-10-19", "2026-11-30")
    for e in events:
        if not (window[0] <= e["at"][:10] < window[1]):
            F(f"{e['id']} outside the window: {e['at']}")
            break
    for sid, evs in sess.items():
        if len({e["buyerId"] for e in evs}) != 1:
            F(f"{sid} has several buyers")
        seen = set()
        for e in evs:
            if e["type"] in ("click", "add_to_cart") and e["productId"] not in seen:
                F(f"{e['id']} {e['type']} before a view of {e['productId']}")
                break
            if e["type"] == "view":
                seen.add(e["productId"])
    n_s = len(sess)
    views = sum(e["type"] == "view" for e in events)
    clicks = sum(e["type"] == "click" for e in events)
    buy_s = sum(any(e["type"] == "buy" for e in v) for v in sess.values())
    ask_s = sum(any(e["type"] == "ask" for e in v) for v in sess.values())
    atc_s = sum(any(e["type"] == "add_to_cart" for e in v) for v in sess.values())
    rev = sum(e["value"] for e in events if e["type"] == "buy")
    days = len({e["at"][:10] for e in events})

    pers = j("personas.json") if os.path.exists(os.path.join(S, "personas.json")) else None
    if not pers:
        F("personas.json missing")
    else:
        w = sum(p["weight"] for p in pers["personas"])
        if abs(w - 1) > 0.001:
            F(f"persona weights sum to {w:.4f}")
        sh = sum(s["share"] for s in pers["segments"])
        if abs(sh - 1) > 0.001:
            F(f"segment shares sum to {sh:.4f}")
        segs = {s["id"] for s in pers["segments"]}
        held = j("heldout.json")["buyers"]
        allp = pers["personas"] + held
        if len({p["id"] for p in allp}) != len(allp):
            F("duplicate persona ids")
        for p in allp:
            if p["segment"] not in segs:
                F(f"{p['id']} unknown segment {p['segment']}")
            if not (0 <= p["askTendency"] <= 1) or p["budgetMyr"]["min"] > p["budgetMyr"]["max"]:
                F(f"{p['id']} askTendency/budget out of range")
            if p["patience"] not in ("low", "medium", "high"):
                F(f"{p['id']} patience {p['patience']}")
            lt = p["landing"]
            if lt.startswith("product:") and lt[8:] not in P:
                F(f"{p['id']} landing on unknown product {lt}")
            for t in p["tasks"]:
                if not t["id"].startswith(p["id"] + "-") or t["goalType"] not in ("purchase", "purchase_if_possible", "browse"):
                    F(f"{t['id']} id/goalType")
                for wnt in t["wants"]:
                    pid = wnt.get("productId")
                    if pid is not None and pid not in P:
                        F(f"{t['id']} wants unknown product {pid}")
                    opts = {o["id"]: {v["id"] for v in o["values"]} for o in P[pid].get("options", [])} if pid in P else {}
                    for oid, val in (wnt.get("choices") or {}).items():
                        if oid not in opts:
                            continue    # a choice the store doesn't offer yet (a wish): allowed
                        for v in (val if isinstance(val, list) else [val]):
                            if v not in opts[oid] and t["goalType"] == "purchase":
                                F(f"{t['id']} purchase task picks {oid}={v}, not offered on {pid}")
        if not (25 <= len(pers["personas"]) <= 35):
            F(f"{len(pers['personas'])} personas (expected about 30)")
        if not (12 <= len(held) <= 15):
            F(f"{len(held)} heldout buyers (expected 12-15)")

    summary = {
        "pack": pack, "products": len(products), "policies": len(policies), "enquiries": len(enq),
        "messages": sum(len(e["messages"]) for e in enq),
        "topics": dict(Counter(l["topic"] for l in labels.values())),
        "triggering_pairs": {f"{k[0]}|{k[1]}": v for k, v in sorted(over.items(), key=lambda x: -x[1])[:14]},
        "events": len(events), "sessions": n_s, "ctr": round(clicks / views, 3), "cvr": round(buy_s / n_s, 4),
        "cart_abandonment": round(1 - buy_s / atc_s, 3) if atc_s else None, "ask_rate": round(ask_s / n_s, 4),
        "revenue_myr": round(rev, 2), "revenue_per_day": round(rev / max(days, 1), 2),
        "personas": len(pers["personas"]) if pers else 0, "fails": len(fails),
    }
    print(json.dumps(summary, indent=1))
    for f in fails[:40]:
        print("FAIL", f)
    if len(fails) > 40:
        print(f"... {len(fails) - 40} more")
    return not fails


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    ok = all([check(p) for p in (["winter", "cake"] if which == "all" else [which])])
    sys.exit(0 if ok else 1)
