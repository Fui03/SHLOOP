#!/usr/bin/env python3
"""Automatic checks for written chat batches and assembled packs.

  python3 -I data/tools/validate.py --batch data/_build/cake/written/cake_b03.json   # one writer batch
  python3 -I data/tools/validate.py --all                                            # every written batch + duplicates across batches
  python3 -I data/tools/validate.py --assembled                                      # final packs (timestamps, ids, files)

Prints a JSON report: {"errors": [...], "warnings": [...]} with thread ids. Errors must be fixed;
warnings are for a human/LLM reviewer to judge.
"""
import glob, json, os, re, sys
from collections import defaultdict
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

NEG = r"(?:not|no|non|x|tak|tidak|belum|bukan|yet to|without|haven't|havent|don't|dont|isn't|isnt|aren't|arent)"
HALAL_BAD = [
    (re.compile(r"\b(?:we are|we're|is|are|semua|memang|confirm|confirmed|sure)\s+halal\b", re.I), "halal claim"),
    (re.compile(r"\b100\s?%\s*halal\b", re.I), "100% halal claim"),
    (re.compile(r"\bmuslim[- ]?friendly\b", re.I), "muslim-friendly claim"),
    (re.compile(r"\bhalal[- ]?friendly\b", re.I), "halal-friendly claim"),
    (re.compile(r"\b(?:mesra muslim|dijamin halal|ditanggung halal|confirm halal|halal je|memang halal|suitable for muslims?)\b", re.I), "BM/indirect halal claim"),
]
CERT = re.compile(r"(halal[- ]?cert\w*|cert\w*\s+halal|jakim[- ]?cert\w*|sijil halal|logo halal|halal logo)", re.I)
NUTFREE = re.compile(r"\bnut[- ]?free\b|\bno traces\b|\ballergen[- ]?free\b|\b(?:100% )?safe for (?:your |the )?(?:kid|child|son|daughter|allerg)\w*|\bconfirm safe\b", re.I)
WARMTH_BAD = [
    (re.compile(r"\bguarantee[ds]?\b(?![^.]{0,40}\b(?:not|no|can't|cannot|tak)\b)", re.I), "guarantee claim"),
    (re.compile(r"\b(?:won't|will not|wont|confirm(?:ed)? (?:you )?(?:won't|will not)|sure (?:won't|tak))\s+(?:feel |be )?(?:cold|sejuk|freeze|freezing)\b", re.I), "won't-feel-cold claim"),
    (re.compile(r"\bconfirm(?:ed)?\s+(?:enough|ok|can|cukup|boleh|warm enough|tahan)\b", re.I), "confirm-enough claim"),
    (re.compile(r"\b100\s?%\s*(?:warm|waterproof|enough|cukup)\b", re.I), "100% claim"),
    (re.compile(r"\b(?:airline[- ]approved|approved by (?:all )?airlines?|confirm(?:ed)? (?:can )?(?:bring|bawa)|sure (?:can )?(?:bring|bawa))\b", re.I), "airline claim"),
]
WATERPROOF = re.compile(r"\b(?:waterproof|kalis air)\b", re.I)
PLACEHOLDER = re.compile(r"\{[A-Z_]+\}")
RM = re.compile(r"RM\s?(\d{1,4}(?:\.\d{1,2})?)", re.I)
MALAY = re.compile(r"\b(nak|nk|tak|x|boleh|blh|ke|ada|sy|saya|tu|ni|dgn|dengan|utk|untuk|kat|kt|brp|berapa|tq|terima|kasih|tanya|nanti|dah|sbb|sebab|mcm|macam|tolong|tlg|kek|hantar|harga|ye|ya|sis|akak|kak|encik|puan|salam)\b", re.I)

PACKS = [p for p in ("cake", "clothing", "winter") if os.path.exists(os.path.join(ROOT, "packs", p, "enquiries.json")) or os.path.isdir(os.path.join(ROOT, "_build", p, "written"))]
if "--pack" in sys.argv:
    PACKS = [sys.argv[sys.argv.index("--pack") + 1]]

def allowed_amounts(pack):
    s = set()
    cat = json.load(open(os.path.join(ROOT, "packs", pack, "catalog.json")))
    for p in cat["products"]:
        s.add(round(p["base_price"], 2))
        for g in p["page"].get("option_groups", []):
            for v in g.get("values", []):
                if v.get("surcharge"):
                    s.add(round(v["surcharge"], 2)); s.add(round(p["base_price"] + v["surcharge"], 2))
    for f in cat.get("flavours", []):
        if f.get("single_slice_price"): s.add(f["single_slice_price"])
    if pack == "winter":
        base = set(s)
        for p in cat["products"]:
            for v in (p["attributes"].get("grade_prices") or {}).values():
                base.add(v)
        diffs = {2.0, 4.0, 5.0, 10.0, 16.0, 26.0, 32.0, 36.0, 42.0, 6.0, 20.0, 9.0, 18.0}
        fees = {7.0, 14.0, 15.0, 25.0, 12.0, 5.0}
        s = set(base) | diffs | fees | {150.0, 250.0, 100.0, 60.0}
        s |= {round(b + x, 2) for b in base for x in diffs} | {round(b * q, 2) for b in base for q in (2, 3, 4)}
        s |= {round(b * 0.89, 2) for b in base} | {round(b * 0.85, 2) for b in base} | {round(b * 0.15, 2) for b in base} | {round(b * 0.11, 2) for b in base}
        s |= {round(b + f, 2) for b in set(s) for f in fees}
        return s
    if pack == "cake":
        fees = {10.0, 18.0}
        surch = {round(k * 2.0 + j * 1.5, 2) for k in range(0, 7) for j in range(0, 7) if k + j <= 6}
        base = set(s)
        s |= fees | {150.0, 111.0, 3.0, 12.0} | surch
        s |= {round(b + x, 2) for b in base for x in surch}
        s |= {round(b + f, 2) for b in set(s) for f in fees}
        s |= {round(b * q, 2) for b in base for q in (2, 3, 4, 5, 10)}
    else:
        base = set(s)
        s |= {8.0, 15.0, 150.0}
        s |= {round(b * 0.85, 2) for b in base} | {round(b * 0.15, 2) for b in base}
        s |= {round(b + f, 2) for b in base for f in (8.0, 15.0)}
    return s

def load_plan(pack):
    return {p["id"]: p for p in json.load(open(os.path.join(ROOT, "_build", pack, "plan.json")))}

def check_thread(t, p, amounts, errors, warnings):
    tid = t.get("id")
    msgs = t.get("messages") or []
    if not msgs:
        errors.append({"id": tid, "issue": "no messages"}); return
    for m in msgs:
        if m.get("from") not in ("customer", "staff"):
            errors.append({"id": tid, "issue": f"bad 'from': {m.get('from')}"})
        if not (m.get("text") or "").strip():
            errors.append({"id": tid, "issue": "empty message text"})
        extra = set(m) - {"from", "text", "gap_minutes"}
        if extra:
            errors.append({"id": tid, "issue": f"unexpected keys {sorted(extra)}"})
        txt = m.get("text") or ""
        for ph in PLACEHOLDER.findall(txt):
            if ph != "{ORDER_ID}":
                errors.append({"id": tid, "issue": f"unknown placeholder {ph}"})
        if "{ORDER_ID}" in txt and not p.get("linked_order_id"):
            errors.append({"id": tid, "issue": "{ORDER_ID} used but thread has no linked order"})
    if msgs[0].get("from") != "customer":
        errors.append({"id": tid, "issue": "first message is not from the customer"})
    if not any(m.get("from") == "staff" for m in msgs):
        errors.append({"id": tid, "issue": "no staff reply"})
    n = len(msgs)
    lo, hi = {"short": (2, 4), "medium": (3, 8), "long": (6, 14)}[p["length"]]
    if not (lo <= n <= hi):
        warnings.append({"id": tid, "issue": f"length '{p['length']}' but {n} messages"})
    staff_txt = " \n".join(m["text"] for m in msgs if m.get("from") == "staff")
    for rx, why in HALAL_BAD:
        for mm in rx.finditer(staff_txt):
            pre = staff_txt[max(0, mm.start() - 25):mm.start()].lower()
            if not re.search(NEG, pre):
                errors.append({"id": tid, "issue": f"staff {why}: '{staff_txt[max(0, mm.start()-30):mm.end()+10]}'"})
    for mm in CERT.finditer(staff_txt):
        win = staff_txt[max(0, mm.start() - 40):mm.end() + 25].lower()
        if not re.search(NEG, win) and "supplier" not in win and "pembekal" not in win:
            warnings.append({"id": tid, "issue": f"staff mentions certification without clear negation: '{win}'"})
    if p["pack"] == "winter":
        for rx, why in WARMTH_BAD:
            for mm in rx.finditer(staff_txt):
                pre = staff_txt[max(0, mm.start() - 30):mm.start()].lower()
                if not re.search(NEG + r"|can't|cannot|tak boleh|unable", pre):
                    errors.append({"id": tid, "issue": f"staff {why}: '{staff_txt[max(0, mm.start()-30):mm.end()+15]}'"})
        for mm in WATERPROOF.finditer(staff_txt):
            win = staff_txt[max(0, mm.start() - 35):mm.start()].lower()
            if not re.search(NEG + r"|water-repellent|water repellent|repellent", win):
                errors.append({"id": tid, "issue": f"staff says waterproof without negation: '{staff_txt[max(0, mm.start()-35):mm.end()+10]}'"})
        if p["labels"]["topic"] == "size_advice" and p["labels"].get("correct_size") not in (None, "not_available"):
            cs = p["labels"]["correct_size"]
            if not re.search(rf"(?<![A-Za-z]){re.escape(cs)}(?![A-Za-z])", staff_txt):
                warnings.append({"id": tid, "issue": f"staff never recommends the planned size {cs}"})
    if p["pack"] == "cake" and NUTFREE.search(staff_txt):
        mm = NUTFREE.search(staff_txt)
        pre = staff_txt[max(0, mm.start() - 30):mm.start()].lower()
        if not re.search(r"(cannot|can't|cant|not|no|tak|tidak|x)\b.*", pre):
            errors.append({"id": tid, "issue": f"staff claims nut-free: '{staff_txt[max(0, mm.start()-30):mm.end()+10]}'"})
    order_total = None
    if p.get("order"):
        order_total = round(p["order"]["total_myr"], 2)
    for mm in RM.finditer(staff_txt):
        v = round(float(mm.group(1)), 2)
        if v not in amounts and v != order_total:
            warnings.append({"id": tid, "issue": f"staff quotes RM{mm.group(1)} (not a catalog/policy amount; check)"})
    if p["language_style"] in ("bm_casual",):
        first = next((m["text"] for m in msgs if m.get("from") == "customer"), "")
        if not MALAY.search(" ".join(m["text"] for m in msgs if m.get("from") == "customer")):
            warnings.append({"id": tid, "issue": "language_style bm_casual but no Malay markers in customer text"})
    if p["pack"] == "clothing" and p["labels"].get("correct_size") and p["labels"]["topic"] == "size_advice":
        cs = p["labels"]["correct_size"]
        if cs not in ("FREE", "not_available") and not re.search(rf"(?<![A-Za-z]){re.escape(cs)}(?![A-Za-z])", staff_txt):
            warnings.append({"id": tid, "issue": f"staff never recommends the planned size {cs}"})
    if p["outcome"].startswith("ordered") and not re.search(r"(order|paid|bayar|dah|done|placed|checkout|beli|book|confirm|ok)", " ".join(m["text"] for m in msgs[-4:]), re.I):
        warnings.append({"id": tid, "issue": f"outcome {p['outcome']} not visible near the end"})

def shingles(s, k=3):
    w = re.sub(r"[^a-z0-9 ]", " ", s.lower()).split()
    return {" ".join(w[i:i + k]) for i in range(max(1, len(w) - k + 1))}

def dup_check(threads, warnings, errors):
    firsts = []
    for t in threads:
        c = next((m["text"] for m in t["messages"] if m.get("from") == "customer"), "")
        firsts.append((t["id"], c, shingles(c)))
    seen = {}
    for tid, c, sh in firsts:
        key = re.sub(r"\W+", "", c.lower())
        if len(key) > 12 and key in seen:
            errors.append({"id": tid, "issue": f"first customer message identical to {seen[key]}"})
        seen.setdefault(key, tid)
    for i in range(len(firsts)):
        a = firsts[i]
        if len(a[2]) < 4:
            continue
        for j in range(i + 1, len(firsts)):
            b = firsts[j]
            if len(b[2]) < 4:
                continue
            inter = len(a[2] & b[2])
            if inter and inter / len(a[2] | b[2]) > 0.6:
                warnings.append({"id": b[0], "issue": f"first customer message near-duplicate of {a[0]}"})

def validate_batch(path):
    b = os.path.basename(path)
    pack = "cake" if ("/cake/" in path or b.startswith("cake")) else ("winter" if ("/winter/" in path or b.startswith("winter")) else "clothing")
    plan = load_plan(pack)
    amounts = allowed_amounts(pack)
    errors, warnings = [], []
    try:
        data = json.load(open(path))
    except Exception as e:
        return {"errors": [{"id": None, "issue": f"invalid JSON: {e}"}], "warnings": []}
    bname = os.path.basename(path)
    bpath = os.path.join(ROOT, "_build", pack, "batches", bname)
    expected = [x["id"] for x in json.load(open(bpath))] if os.path.exists(bpath) else None
    ids = [t.get("id") for t in data]
    if expected is not None:
        if ids != expected:
            miss = sorted(set(expected) - set(ids)); extra = sorted(set(ids) - set(expected))
            errors.append({"id": None, "issue": f"ids differ from batch input (missing {miss[:10]}, extra {extra[:10]}, order_ok={ids == [i for i in expected if i in ids]})"})
    for t in data:
        if t.get("id") not in plan:
            errors.append({"id": t.get("id"), "issue": "unknown id"}); continue
        check_thread(t, plan[t["id"]], amounts, errors, warnings)
    dup_check(data, warnings, errors)
    return {"file": path, "threads": len(data), "errors": errors, "warnings": warnings}

def validate_all():
    out = {"batches": [], "cross_batch": {"errors": [], "warnings": []}}
    for pack in PACKS:
        allt = []
        plan = load_plan(pack)
        written = sorted(glob.glob(os.path.join(ROOT, "_build", pack, "written", "*.json")))
        for f in written:
            r = validate_batch(f)
            out["batches"].append({"file": os.path.basename(f), "threads": r.get("threads"), "errors": len(r["errors"]), "warnings": len(r["warnings"])})
            try:
                allt += json.load(open(f))
            except Exception:
                pass
        ids = [t["id"] for t in allt]
        missing = sorted(set(plan) - set(ids))
        if missing:
            out["cross_batch"]["errors"].append({"pack": pack, "issue": f"{len(missing)} plan threads not written", "examples": missing[:10]})
        dup_check(allt, out["cross_batch"]["warnings"], out["cross_batch"]["errors"])
    return out

def validate_assembled():
    errors, warnings = [], []
    for pack in PACKS:
        cal = json.load(open(os.path.join(ROOT, "packs", pack, "calendar.json")))
        end = cal["window"]["end"]
        enq = json.load(open(os.path.join(ROOT, "packs", pack, "enquiries.json")))
        plan = load_plan(pack)
        if enq["count"] != len(plan):
            errors.append({"pack": pack, "issue": f"enquiries {enq['count']} != plan {len(plan)}"})
        for t in enq["threads"]:
            prev = None
            for m in t["messages"]:
                at = datetime.fromisoformat(m["at"])
                if prev and at < prev:
                    errors.append({"id": t["id"], "issue": "timestamps not monotonic"})
                prev = at
                if "{" in m["text"] and "}" in m["text"] and PLACEHOLDER.search(m["text"]):
                    errors.append({"id": t["id"], "issue": "placeholder left in text"})
            if t["messages"][-1]["at"][:10] > "2026-12-02":
                warnings.append({"id": t["id"], "issue": f"thread runs to {t['messages'][-1]['at']}"})
        sig = json.load(open(os.path.join(ROOT, "packs", pack, "signals.json")))
        if sig["count"] != enq["count"]:
            errors.append({"pack": pack, "issue": "signals count mismatch"})
        lab = json.load(open(os.path.join(ROOT, "_truth", pack, "enquiry_labels.json")))
        if lab["count"] != enq["count"]:
            errors.append({"pack": pack, "issue": "labels count mismatch"})
    return {"errors": errors, "warnings": warnings}

if __name__ == "__main__":
    if "--batch" in sys.argv:
        r = validate_batch(sys.argv[sys.argv.index("--batch") + 1])
    elif "--assembled" in sys.argv:
        r = validate_assembled()
    else:
        r = validate_all()
    print(json.dumps(r, indent=1, ensure_ascii=False))
