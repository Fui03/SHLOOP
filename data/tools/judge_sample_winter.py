#!/usr/bin/env python3
"""Build stratified blind-judge samples for the winter pack and score judge answers against hidden labels.

  python3 -I tools/judge_sample_winter.py make  [n_per_judge=30] [judges=4]   -> _build/judge_winter/sample_<i>.json (+ key.json)
  python3 -I tools/judge_sample_winter.py score <workflow_output.json>          -> accuracy report
"""
import json, os, random, sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_winter import TOPIC_NAMES  # noqa: E402

OUTCOMES = {
    "ordered": "ordered (incl. express or pickup)", "ordered_with_swap": "ordered a bundle with a change done by hand (notes / top-up link)",
    "ordered_default": "gave up on the change, ordered the standard bundle", "ordered_other": "ordered something else instead (e.g. singles)",
    "no_order": "left without ordering", "undecided": "undecided / will think", "post_purchase": "about an existing order", "n_a": "not a sales chat",
}
NORM = {"ordered_express": "ordered", "ordered_pickup": "ordered"}
D = os.path.join(ROOT, "_build", "judge_winter")

def make(n=30, judges=4):
    th = {t["id"]: t for t in json.load(open(os.path.join(ROOT, "packs", "winter", "enquiries.json")))["threads"]}
    labels = {l["thread_id"]: l for l in json.load(open(os.path.join(ROOT, "_truth", "winter", "enquiry_labels.json")))["labels"]}
    rng = random.Random(7)
    by_topic = defaultdict(list)
    for tid, l in labels.items():
        by_topic[l["topic"]].append(tid)
    for v in by_topic.values():
        rng.shuffle(v)
    picked = []
    total = n * judges
    # at least 3 per topic, then proportional
    for t, v in by_topic.items():
        picked += v[:3]
    rest = [tid for t, v in by_topic.items() for tid in v[3:]]
    rng.shuffle(rest)
    picked += rest[:max(0, total - len(picked))]
    rng.shuffle(picked)
    os.makedirs(D, exist_ok=True)
    key = {}
    for i in range(judges):
        chunk = picked[i::judges]
        items = []
        for j, tid in enumerate(chunk):
            sid = f"J{i+1}-{j+1:02d}"
            t = th[tid]
            key[sid] = {"thread_id": tid, "topic": labels[tid]["topic"], "outcome": NORM.get(labels[tid]["outcome"], labels[tid]["outcome"]),
                        "secondary": [a["topic"] for a in labels[tid]["asks"] if a["role"] == "secondary"]}
            items.append({"sample_id": sid, "channel": t["channel"], "entry_point": t["entry_point"],
                          "messages": [{"from": m["from"], "author": m["author"], "at": m["at"], "text": m["text"]} for m in t["messages"]]})
        json.dump({"store": "Kabus Travel Wear (winter travel clothing, Puchong)", "topics": TOPIC_NAMES, "outcomes": OUTCOMES, "threads": items},
                  open(os.path.join(D, f"sample_{i+1}.json"), "w"), indent=1, ensure_ascii=False)
    json.dump(key, open(os.path.join(D, "key.json"), "w"), indent=1)
    print(json.dumps({"judges": judges, "threads": len(picked), "topics_covered": len({key[k]['topic'] for k in key})}))

def score(path):
    res = json.load(open(path))
    if isinstance(res, dict):
        res = res.get("result", res)
    key = json.load(open(os.path.join(D, "key.json")))
    tot = top = out = 0; real = []; facts = []; other = []; miss = Counter(); omiss = Counter()
    for r in res:
        if not r:
            continue
        for j in r["judgements"]:
            k = key.get(j["sample_id"])
            if not k:
                continue
            tot += 1
            ok = j["topic"] == k["topic"] or (j.get("secondary_topic") and j["secondary_topic"] == k["topic"] and j["topic"] in k["secondary"])
            top += ok
            if not ok: miss[(k["topic"], j["topic"])] += 1
            jo = NORM.get(j["outcome"], j["outcome"])
            out += jo == k["outcome"]
            if jo != k["outcome"]: omiss[(k["outcome"], jo)] += 1
            real.append(j["realism_1_to_10"])
            facts += [(j["sample_id"], k["thread_id"], f) for f in j["fact_errors"]]
            other += [(j["sample_id"], k["thread_id"], f) for f in j["other_issues"]]
    print(json.dumps({"threads": tot, "topic_accuracy": round(top / tot, 3), "outcome_accuracy": round(out / tot, 3), "mean_realism": round(sum(real) / len(real), 2),
                      "fact_error_flags": len(facts), "other_issue_flags": len(other),
                      "topic_misses": [f"{a} -> {b} x{c}" for (a, b), c in miss.most_common(12)],
                      "outcome_misses": [f"{a} -> {b} x{c}" for (a, b), c in omiss.most_common(10)]}, indent=1))
    json.dump({"facts": facts, "other": other}, open(os.path.join(D, "flags.json"), "w"), indent=1, ensure_ascii=False)

if __name__ == "__main__":
    if sys.argv[1] == "make":
        make(*(int(x) for x in sys.argv[2:4]))
    else:
        score(sys.argv[2])
