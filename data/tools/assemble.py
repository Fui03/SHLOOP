#!/usr/bin/env python3
"""Merge writer output with the plan into the final, agent-visible files.

Reads   _build/<pack>/plan.json, _build/<pack>/customers.json, _build/<pack>/written/*.json
Writes  packs/<pack>/enquiries.json     conversational threads (what the merchant's inbox holds)
        packs/<pack>/signals.json       one Signal per thread (customer side only), plan contract {id, text, channel, at}
        _truth/<pack>/enquiry_labels.json   hidden ground truth per thread (never give this to the agent)

Timestamps are assigned here (deterministically) from the plan: first message at started_at, first
staff reply at first_reply_at, then realistic gaps that respect chat hours.

Usage: python3 -I data/tools/assemble.py
"""
import glob, hashlib, json, math, os, random, sys
from datetime import datetime, timedelta, time, date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAFF_DISPLAY = {"lina": "Lina", "aina": "Aina", "jess": "Jess", "hana": "Hana", "syaz": "Syaz", "joanne": "Joanne", "aiman": "Aiman", "kavitha": "Kavitha"}

AWAY = {
    "cake": {
        "whatsapp": "Hi! Thanks for messaging Kek Kita Bakehouse 🎂 We're away right now. Chat hours: Tue–Sun 10am–9pm, Mon 11am–5pm. We'll reply as soon as we're back. You can order any time at kekkita.example",
        "web_chat": "We're offline at the moment. Leave your message here and we'll reply when we're back (Tue–Sun 10am–9pm, Mon 11am–5pm).",
    },
    "clothing": {
        "whatsapp": "Hi, thank you for contacting Benang Studio 🧵 We're away now. Chat hours: Mon–Fri 9am–6pm, Sat 10am–2pm. We'll get back to you soon!",
        "web_chat": "We're offline right now. Leave a message and we'll reply during chat hours (Mon–Fri 9am–6pm, Sat 10am–2pm).",
    },
}

AWAY["winter"] = {
    "whatsapp": "Hi! Thanks for messaging Kabus Travel Wear ❄️ We're offline now. Chat hours: Mon–Sat 10am–7pm (from 15 Nov also Sun 12–5pm). We'll reply as soon as we're back. You can order any time at kabus.example",
    "web_chat": "We're offline right now. Leave your message and we'll reply during chat hours (Mon–Sat 10am–7pm; from 15 Nov also Sun 12–5pm).",
    "marketplace_chat": "Hi, welcome to Kabus Travel Wear! ❄️ We're away at the moment and will reply during working hours (Mon–Sat 10am–7pm). Orders placed now are processed in order. Thank you for your patience!",
}

def away_text(pack, d, channel):
    txt = AWAY[pack][channel]
    if pack == "winter" and d.isoformat() in ("2026-11-07", "2026-11-08", "2026-11-09"):
        txt += " Happy Deepavali! We're closed 8–9 Nov and back on Tue 10 Nov."
    if pack == "clothing" and d.isoformat() in ("2026-11-27", "2026-11-28"):
        txt += " This sale weekend (28–29 Nov) we're also online 10am–6pm."
    return txt

def chat_hours(pack, d, staff):
    """Return (open, close) in hours for staff replies on date d, or None if closed."""
    wd = d.weekday()
    if pack == "winter":
        if d.isoformat() in ("2026-11-08", "2026-11-09"):
            return (21, 23.5) if staff == "joanne" else None
        if staff == "joanne":
            return (10, 23.5)
        if wd < 6:
            return (10, 19)
        return (12, 17) if d.isoformat() >= "2026-11-15" else None
    if pack == "cake":
        if wd == 0:
            return (11, 17) if staff != "lina" else (11, 23.5)
        return (10, 21) if staff != "lina" else (10, 23.5)
    if d.isoformat() in ("2026-11-28", "2026-11-29"):
        return (10, 18)  # extra chat hours on the sale weekend
    hours = {0: (9, 18), 1: (9, 18), 2: (9, 18), 3: (9, 18), 4: (9, 18), 5: (10, 14), 6: None}
    return hours[wd]

def clamp_to_hours(pack, t, staff, rng):
    for _ in range(8):
        h = chat_hours(pack, t.date(), staff)
        hh = t.hour + t.minute / 60
        if h and h[0] <= hh < h[1]:
            return t
        if h and hh < h[0]:
            return datetime.combine(t.date(), time(int(h[0]), int((h[0] % 1) * 60))) + timedelta(minutes=rng.randint(1, 35))
        t = datetime.combine(t.date() + timedelta(days=1), time(0, 0))
        h2 = chat_hours(pack, t.date(), staff)
        if h2:
            return datetime.combine(t.date(), time(int(h2[0]), 0)) + timedelta(minutes=rng.randint(1, 35))
    return t

def lognorm(rng, median, sigma):
    return rng.lognormvariate(math.log(median), sigma)

def assign_times(p, msgs, rng):
    pack = p["pack"]
    start = datetime.fromisoformat(p["started_at"][:19])
    first_reply = datetime.fromisoformat(p["first_reply_at"][:19])
    speed = p["reply_speed"]
    staff_med = {"quick": 3, "slow": 14, "very_slow": 45, "next_morning": 5, "next_working_day": 8}.get(speed, 5)
    out = []
    t = start
    seen_staff = False
    prev_from = None
    for i, m in enumerate(msgs):
        gap = m.get("gap_minutes")
        if i == 0:
            t = start
        elif m["from"] == "customer":
            if gap is not None:
                t = t + timedelta(minutes=float(gap))
            elif prev_from == "customer":
                t = t + timedelta(seconds=rng.randint(8, 80))
            else:
                t = t + timedelta(minutes=max(0.3, lognorm(rng, 2.5, 1.0)))
        else:  # staff
            if not seen_staff:
                t = max(first_reply, t + timedelta(seconds=40))
                if gap is not None:
                    t = max(t, out[-1]["_t"] + timedelta(minutes=float(gap)))
            else:
                if gap is not None:
                    t = t + timedelta(minutes=float(gap))
                elif prev_from == "staff":
                    t = t + timedelta(seconds=rng.randint(10, 70))
                else:
                    t = t + timedelta(minutes=max(0.4, lognorm(rng, staff_med if speed in ("slow", "very_slow") else 3, 0.8)))
                t = clamp_to_hours(pack, t, p["staff"], rng)
            seen_staff = True
        out.append({**m, "_t": t})
        prev_from = m["from"]
    return out

def build_pack(pack):
    bdir = os.path.join(ROOT, "_build", pack)
    plan = json.load(open(os.path.join(bdir, "plan.json")))
    customers = {c["id"]: c for c in json.load(open(os.path.join(bdir, "customers.json")))}
    written = {}
    for f in sorted(glob.glob(os.path.join(bdir, "written", "*.json"))):
        for t in json.load(open(f)):
            if t["id"] in written:
                print(f"WARN duplicate written id {t['id']} in {f}", file=sys.stderr)
            written[t["id"]] = t
    missing = [p["id"] for p in plan if p["id"] not in written]
    if missing:
        print(f"{pack}: {len(missing)} threads not written yet, e.g. {missing[:5]}", file=sys.stderr)
    orders = {o["id"]: o for o in json.load(open(os.path.join(ROOT, "packs", pack, "orders.json")))["orders"]}
    threads, signals, labels = [], [], []
    seen_customers = set()
    for p in plan:
        w = written.get(p["id"])
        if not w:
            continue
        rng = random.Random(int(hashlib.sha256(p["id"].encode()).hexdigest()[:12], 16))
        msgs = [dict(m) for m in w["messages"] if (m.get("text") or "").strip()]
        oid = p.get("linked_order_id")
        for m in msgs:
            m["text"] = m["text"].replace("{ORDER_ID}", oid or "my order").strip()
        timed = assign_times(p, msgs, rng)
        final = []
        cust_name = p["customer_display_name"]
        st0 = datetime.fromisoformat(p["started_at"][:19])
        h0 = chat_hours(pack, st0.date(), "aina")
        started_closed = (h0 is None) or not (h0[0] <= st0.hour + st0.minute / 60 < h0[1])
        want_away = p["after_hours"] and started_closed and p["channel"] in ("whatsapp", "web_chat", "marketplace_chat")
        away_done = False
        if p.get("prefill_message"):
            final.append({"from": "customer", "author": cust_name, "_t": st0, "text": p["prefill_message"], "kind": "prefill"})
            if want_away and pack == "winter":   # the auto-reply answers the first message received
                final.append({"from": "staff", "author": "Auto-reply", "_t": st0 + timedelta(seconds=2), "text": away_text(pack, st0.date(), p["channel"]), "kind": "away_message"})
                away_done = True
        for m in timed:
            t = m["_t"]
            if final and t <= final[-1]["_t"]:
                t = final[-1]["_t"] + timedelta(seconds=rng.randint(4, 40))
            author = STAFF_DISPLAY.get(p["staff"], p["staff"]) if m["from"] == "staff" else cust_name
            final.append({"from": m["from"], "author": author, "_t": t, "text": m["text"]})
            if want_away and not away_done and m["from"] == "customer":
                final.append({"from": "staff", "author": "Auto-reply", "_t": t + timedelta(seconds=2), "text": away_text(pack, t.date(), p["channel"]), "kind": "away_message"})
                away_done = True
        # keep the written order; make times strictly increasing
        for j in range(1, len(final)):
            if final[j]["_t"] <= final[j - 1]["_t"]:
                final[j]["_t"] = final[j - 1]["_t"] + timedelta(seconds=3)
        for j, x in enumerate(final):
            x["id"] = f'{p["id"]}-m{j+1:02d}'
            x["at"] = x.pop("_t").strftime("%Y-%m-%dT%H:%M:%S") + "+08:00"
            final[j] = {k2: x[k2] for k2 in ("id", "from", "author", "at", "text", "kind") if k2 in x}
        cust = customers[p["customer_id"]]
        returning = p["customer_id"] in seen_customers
        seen_customers.add(p["customer_id"])
        thread = {
            "id": p["id"],
            "channel": p["channel"],
            "started_at": final[0]["at"],
            "last_message_at": final[-1]["at"],
            "entry_point": p["entry_point"],
            "customer": {"id": p["customer_id"], "display_name": cust_name, "seen_before_in_inbox": returning},
            "assigned_staff": STAFF_DISPLAY.get(p["staff"], p["staff"]),
            "messages": final,
        }
        threads.append(thread)
        cust_msgs = [x for x in final if x["from"] == "customer" and x.get("kind") != "prefill"]
        staff_msgs = [x for x in final if x["from"] == "staff" and x.get("kind") != "away_message"]
        first_c = cust_msgs[0] if cust_msgs else final[0]
        signals.append({"id": f'sig-{p["id"]}', "threadId": p["id"], "channel": p["channel"], "at": first_c["at"],
                        "customerId": p["customer_id"], "productId": p["entry_point"].get("product_id"),
                        "text": "\n".join(x["text"] for x in cust_msgs),
                        "messageIds": [x["id"] for x in cust_msgs],
                        "replies": [{"id": x["id"], "author": x["author"], "text": x["text"]} for x in staff_msgs]})
        lab = dict(p["labels"])
        labels.append({"thread_id": p["id"], "date": p["date"], "week": p["week"], **lab,
                       "outcome": p["outcome"], "outcome_reason": p["outcome_reason"], "linked_order_ids": p.get("linked_order_ids", []),
                       "entry_source": p["entry_point"]["source"], "language_style": p["language_style"], "channel": p["channel"]})
    threads.sort(key=lambda t: t["started_at"])
    signals.sort(key=lambda s: s["at"])
    pdir = os.path.join(ROOT, "packs", pack)
    def dump(path, obj):
        tmp = path + ".tmp"
        json.dump(obj, open(tmp, "w"), indent=1, ensure_ascii=False)
        os.replace(tmp, path)
    dump(os.path.join(pdir, "enquiries.json"), {"store_id": pack, "timezone": "Asia/Kuala_Lumpur", "count": len(threads), "threads": threads})
    dump(os.path.join(pdir, "signals.json"), {"store_id": pack, "count": len(signals), "signals": signals})
    tdir = os.path.join(ROOT, "_truth", pack)
    os.makedirs(tdir, exist_ok=True)
    dump(os.path.join(tdir, "enquiry_labels.json"), {"store_id": pack, "count": len(labels),
         "how_to_use": "Join on thread_id. 'asks' lists every request in the thread with the label key a fix must match (see resolution_matchers.json), whether a live fix would have prevented that ask, and the outcome if fixed. A thread disappears after a fix only if all its asks are resolved and preventable.",
         "labels": labels})
    print(f"{pack}: {len(threads)} threads assembled, {sum(len(t['messages']) for t in threads)} messages")

if __name__ == "__main__":
    for pack in (sys.argv[1:] or ["cake", "clothing"]):
        build_pack(pack)
