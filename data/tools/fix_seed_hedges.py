"""Deterministic second pass over the seed conversations (run after the AI rewrites, before build_seed.py build).

Removes formulaic stock caveats the first pass missed (it searched "stock", not the Malay "stok") and the cake's
Pistachio Kunafa daily cap, writing _build/seed/<pack>/written/rewrite_zz_hedges.json.

  python3 -I tools/fix_seed_hedges.py [data dir, default: this folder]
"""
import json, os, re, sys
DATA = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RULES = [
    (re.compile(r",?\s*(kalau|asalkan|selagi)\s+(ada\s+)?stok(\s+ada)?(\s+ya)?(?=[\s.,!]|$)", re.I), ""),
    (re.compile(r",?\s*tertakluk(\s+pada)?\s+stok", re.I), ""),
    (re.compile(r"kami pack ikut stok yang ada", re.I), "kami pack macam tu"),
    (re.compile(r"kami pack ikut stok", re.I), "kami pack macam tu"),
    (re.compile(r"kalau ada stok we'll pack it", re.I), "we'll pack it"),
    (re.compile(r",?\s*(subject to stock|while stock lasts|stock permitting|if stock allows|as long as stock (is there|ada))", re.I), ""),
    (re.compile(r"order notes we'll pack it"), "order notes, we'll pack it"),
]
MANUAL = {
    "winter": {
        "XL ada in black and grey. Beige XL takde stok ya.": "XL ada in black, grey and beige 👍",
        "Thermal paling tebal yang kami ada stok sekarang Extra Warm (-5 to 0°C).": "Thermal paling tebal yang kami jual sekarang Extra Warm (-5 to 0°C).",
    },
    "cake": {
        "Order at least 2 days ahead, and it's limited to 15 a day, so earlier is better.": "Order at least 2 days ahead.",
        ", limit 15 biji sehari dan kena order 2 hari awal": " dan kena order 2 hari awal",
        "Do order early, the pistachio is limited to 15 a day and usually sells out by lunchtime.": "Do order by 2pm tomorrow so we can bake it for Saturday.",
        "Ok. Please order early, we only take 15 Pistachio Kunafa orders a day and they've been going fast. – Lina": "Ok. Please order at least 2 days ahead for the Pistachio Kunafa. – Lina",
        "Note that whole cakes need 2 days' notice, and we only take 15 Pistachio orders a day. Today's 15 were gone by lunchtime.": "Note that whole cakes need 2 days' notice.",
        "Try to order tomorrow morning when it reopens, it has been going fast.": "Just order at least 2 days ahead, by 2pm.",
        "ok setting an alarm haha. will go for 2-5pm. thanks so much!": "ok will order tmr morning. will go for 2-5pm. thanks so much!",
        "morning!! managed to get one 🙌 order KK-24851": "morning!! done 🙌 order KK-24851",
        "Buat masa ni tak boleh. Sehari kami buat 15 biji je, semua whole cake.": "Buat masa ni tak boleh, kami buat whole cake je.",
        " Today's orders are still open, but it usually sells out by lunchtime, so better order soon.": "",
        "Whole cakes need 2 days' notice and we only take 15 Pistachio orders a day, so best to book now.": "Whole cakes need 2 days' notice, so best to order soon.",
        "It needs 2 days' notice and we only take 15 a day, been selling out by lunchtime, so order early ya 🙏": "It needs 2 days' notice, so order early ya 🙏",
        "Kena order 2 hari awal, dan kami terima 15 biji sehari je.": "Kena order 2 hari awal.",
        "(order by 2pm two days before), and we only take 15 Pistachio Kunafa orders a day.": "(order by 2pm two days before).",
        "whole cakes need 2 days notice, and the kunafa is capped at 15 a day so grab yours early ya": "whole cakes need 2 days notice so grab yours early ya",
        "Saya buat kek tu whole sahaja, dan had 15 biji sehari.": "Saya buat kek tu whole sahaja.",
        " Sehari 15 biji je, jadi order awal.": " Order awal ya.",
        "Kek penuh perlu order 2 hari awal, dan sehari 15 biji je.": "Kek penuh perlu order 2 hari awal.",
        "2 days' notice, and we only take 15 a day.": "2 days' notice.",
        " We only take 15 orders a day and it often sells out by lunchtime, so best to order early.": " Best to order early.",
        "It needs 2 days' notice and we only take 15 a day, so order early if you decide.": "It needs 2 days' notice, so order early if you decide.",
    },
}
def tidy(s):
    s = re.sub(r"\s+([.,!?])", r"\1", s)
    s = re.sub(r"([.,])\1+", r"\1", s)
    s = re.sub(r",\.", ".", s)
    return re.sub(r"  +", " ", s).strip()
for pack in ("winter", "cake"):
    W = os.path.join(DATA, "_build", "seed", pack, "written")
    edits = {}
    for f in sorted(os.listdir(W)):
        if f.startswith("rewrite_") and f != "rewrite_zz_hedges.json":
            for t in json.load(open(os.path.join(W, f))):
                for e in t["edits"]:
                    edits[e["id"]] = e
    kept = set(json.load(open(os.path.join(DATA, "_build", "seed", pack, "plan.json")))["kept"])
    out, shown = [], 0
    for t in json.load(open(os.path.join(DATA, "packs", pack, "enquiries.json")))["threads"]:
        if t["id"] not in kept:
            continue
        te = []
        for m in t["messages"]:
            if m.get("kind"):
                continue
            e = edits.get(m["id"])
            if e and e.get("drop"):
                continue
            cur = e["text"] if e and "text" in e else m["text"]
            new = cur
            for a, b in MANUAL[pack].items():
                new = new.replace(a, b)
            if pack == "winter" and m["from"] == "staff":
                for rx, rep in RULES:
                    new = rx.sub(rep, new)
            new = tidy(new) if new != cur else new
            if new != cur:
                te.append({"id": m["id"], "text": new})
                print(f"--- {m['id']}\n  - {cur[:260]}\n  + {new[:260]}")
        if te:
            out.append({"thread_id": t["id"], "edits": te})
    json.dump(out, open(os.path.join(W, "rewrite_zz_hedges.json"), "w"), indent=1, ensure_ascii=False)
    print(pack, "threads", len(out), "lines", sum(len(x["edits"]) for x in out))
