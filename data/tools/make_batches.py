#!/usr/bin/env python3
"""Split _build/<pack>/plan.json into writer batches (chronological chunks).

Writer batches hold only what a chat writer needs; hidden scenario labels
(resolvable_by, preventable_if_fixed, category) are left out so the chats read naturally.

Usage: python3 -I data/tools/make_batches.py [batch_size_cake] [batch_size_clothing]
"""
import json, os, sys
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAFF_NAMES = {"lina": "Lina (owner)", "aina": "Aina", "jess": "Jess", "hana": "Hana (owner)", "syaz": "Syaz",
               "joanne": "Joanne (owner)", "aiman": "Aiman", "kavitha": "Kavitha"}
DETAIL_KEYS = ("swaps", "staff_variant", "party_size", "area", "zone", "quantity", "correct_size", "body_size", "between_sizes",
               "info_given", "wants_regular_fit", "demand_item", "findability_item", "root_cause", "buying_for", "state",
               # winter pack
               "size", "top_up_myr", "height_cm", "weight_kg", "trip", "stock_blocked", "staff_practice", "ask", "size_note", "size_chart",
               "fleece_underneath", "verdict", "already_ordered", "town", "express_zone", "express_possible_today", "change_kind",
               "exchange_kind", "jacket_ask", "bundle_kind", "promo", "payment_problem", "restock_item", "group_kind", "group_items",
               "secondary_trip", "secondary_correct_size", "secondary_verdict", "secondary_demand_item")

def chat_open(pack, dt):
    d = dt.date(); h = dt.hour + dt.minute / 60; wd = d.weekday()
    if pack == "winter":
        if d.isoformat() in ("2026-11-08", "2026-11-09"):
            return False
        if wd < 6:
            return 10 <= h < 19
        return d.isoformat() >= "2026-11-15" and 12 <= h < 17
    if pack == "cake":
        o, c = (11, 17) if wd == 0 else (10, 21)
        return o <= h < c
    if d.isoformat() in ("2026-11-28", "2026-11-29"):
        return 10 <= h < 18
    hrs = {0: (9, 18), 1: (9, 18), 2: (9, 18), 3: (9, 18), 4: (9, 18), 5: (10, 14), 6: None}[wd]
    return bool(hrs) and hrs[0] <= h < hrs[1]

def writer_view(p):
    st = datetime.fromisoformat(p["started_at"])
    fr = datetime.fromisoformat(p["first_reply_at"])
    details = {k: p["labels"][k] for k in DETAIL_KEYS if k in p["labels"]}
    details.update(p.get("extra") or {})
    return {
        "id": p["id"],
        "pack": p["pack"],
        "started_at": p["started_at"],
        "weekday": p["weekday"],
        "channel": p["channel"],
        "entry_point": p["entry_point"],
        "prefill_message": p["prefill_message"],
        "customer_display_name": p["customer_display_name"],
        "customer_gender": p["customer_gender"],
        "customer_area": p["customer_area"],
        "language_style": p["language_style"],
        "staff": STAFF_NAMES.get(p["staff"], p["staff"]),
        "after_hours": p["after_hours"],
        "away_message_sent": bool(p["after_hours"] and not chat_open(p["pack"], st) and p["channel"] in ("whatsapp", "web_chat", "marketplace_chat")),
        "reply_speed": p["reply_speed"],
        "first_reply_delay_min": round((fr - st).total_seconds() / 60),
        "length": p["length"],
        "tone": p["tone"],
        "opening": p["opening"],
        "typos": p["typos"],
        "brief": p["brief"],
        "hook": p.get("hook"),
        "secondary": ({"brief": p["secondary"]["brief"], **({"facts": p["secondary"]["facts"]} if p["secondary"].get("facts") else {})} if p.get("secondary") else None),
        "outcome": p["outcome"],
        "outcome_reason": p["outcome_reason"],
        "details": details,
        "order": p.get("order"),
    }

def main():
    if "--pack" in sys.argv:
        pk = sys.argv[sys.argv.index("--pack") + 1]
        rest = [a for a in sys.argv[1:] if a not in ("--pack", pk)]
        sizes = {pk: int(rest[0]) if rest else 40}
    else:
        sizes = {"cake": int(sys.argv[1]) if len(sys.argv) > 1 else 45, "clothing": int(sys.argv[2]) if len(sys.argv) > 2 else 40}
    manifest = []
    for pack, n in sizes.items():
        plan = json.load(open(os.path.join(ROOT, "_build", pack, "plan.json")))
        bdir = os.path.join(ROOT, "_build", pack, "batches")
        os.makedirs(bdir, exist_ok=True)
        os.makedirs(os.path.join(ROOT, "_build", pack, "written"), exist_ok=True)
        for f in os.listdir(bdir):
            os.remove(os.path.join(bdir, f))
        chunks = [plan[i:i + n] for i in range(0, len(plan), n)]
        # fold a tiny last chunk into the previous one
        if len(chunks) > 1 and len(chunks[-1]) < n // 3:
            last = chunks.pop()
            chunks[-1] = chunks[-1] + last
        for i, ch in enumerate(chunks):
            name = f"{pack}_b{i+1:02d}"
            path = os.path.join(bdir, name + ".json")
            json.dump([writer_view(p) for p in ch], open(path, "w"), indent=1, ensure_ascii=False)
            manifest.append({"batch": name, "pack": pack, "input": os.path.relpath(path, ROOT),
                             "output": os.path.join("_build", pack, "written", name + ".json"),
                             "count": len(ch), "first_id": ch[0]["id"], "last_id": ch[-1]["id"],
                             "dates": f'{ch[0]["date"]}..{ch[-1]["date"]}'})
    mpath = os.path.join(ROOT, "_build", "manifest.json") if set(sizes) == {"cake", "clothing"} else os.path.join(ROOT, "_build", next(iter(sizes)), "manifest.json")
    json.dump(manifest, open(mpath, "w"), indent=1)
    print(json.dumps({"batches": len(manifest), "by_pack": {p: sum(1 for m in manifest if m["pack"] == p) for p in sizes}}))

if __name__ == "__main__":
    main()
