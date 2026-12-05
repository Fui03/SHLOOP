# A/B test evaluation

## Overview

An A/B test shows two versions of a product page to shoppers at the same time:

- **Arm A**: the page as it is now (control).
- **Arm B**: the page with the proposed change.

Each shopper is put in one arm and stays there. A shopper is **finished** once they buy or leave. Only finished
shoppers are counted.

The test is evaluated at most twice:

| Look | When | If there is no clear answer |
|---|---|---|
| 1 | both arms have 100 finished shoppers | keep the test running |
| 2 | both arms have 200 finished shoppers | close the test as **held** |

Each look compares A and B on one **primary metric**, which depends on what the change is meant to fix:

| Change | Primary metric | Better |
|---|---|---|
| Content: product name, description, FAQ, info block | **Question rate** | lower |
| Offer: new bundle, bundle contents, option such as a swap | **Conversion rate (CVR)** | higher |

A content fix exists because shoppers kept asking, so it is judged on whether fewer shoppers need to ask. Most
shoppers who ask still buy, so conversion would barely move. A bundle or option exists to make more shoppers buy, so
it is judged on conversion.

The other metrics are **guardrails**: they may not get clearly worse while the primary metric improves.

The outcome is one of:

- **Promote**: B is significantly better. B's change goes live.
- **Demote**: B is significantly worse, or it harms a guardrail. A stays live.
- **Held**: no clear difference after both looks. A stays live.

```mermaid
flowchart TD
    S(["Test starts:<br/>A = current page, B = changed page"]) --> TR["Shoppers arrive,<br/>each put in arm A or B"]
    TR --> F{"Both arms have<br/>100 finished shoppers?"}
    F -- not yet --> TR
    F -- yes --> L1["LOOK 1<br/>compare A and B"]
    L1 --> D1{"Decision"}
    D1 -- promote --> P(["PROMOTED<br/>B goes live"])
    D1 -- demote --> DM(["DEMOTED<br/>A stays live"])
    D1 -- hold --> F2{"Both arms have<br/>200 finished shoppers?"}
    F2 -- not yet --> TR2["More shoppers arrive"] --> F2
    F2 -- yes --> L2["LOOK 2<br/>compare A and B"]
    L2 --> D2{"Decision"}
    D2 -- promote --> P
    D2 -- demote --> DM
    D2 -- hold --> H(["HELD<br/>A stays live"])

    classDef good fill:#d9f2d9,stroke:#2e8b57,color:#000
    classDef bad fill:#fde2e2,stroke:#c0392b,color:#000
    classDef neutral fill:#eceff1,stroke:#607d8b,color:#000
    class P good
    class DM bad
    class H neutral
```

---

## Question rate

The share of shoppers who asked at least one relevant question about the product.

```
                    shoppers who asked at least one relevant question
Question rate  =  ─────────────────────────────────────────────────────
                                 shoppers in the arm
```

- **Counted per shopper, not per question.** A shopper who asks three times counts once.
- **Relevant** means the question is about a product under test. For a content fix, questions about a bundle price
  ("is there a bundle price if I buy these together?") don't count, because a better description can't answer them.
- **Lower is better.**

**Example:** 300 shoppers in each arm. In A, 40 asked; in B, 5 asked.

```
A = 40 / 300 = 13.3%
B =  5 / 300 =  1.7%
```

---

## Conversion rate (CVR)

The share of shoppers who bought.

```
          shoppers who bought at least once
CVR  =  ──────────────────────────────────────
                shoppers in the arm
```

- **Higher is better.**

**Example:** 100 shoppers in each arm. In A, 20 bought; in B, 15 bought.

```
A = 20 / 100 = 20%
B = 15 / 100 = 15%
```

### Relative change

The same result can be described in two ways. For A = 1% and B = 2%:

```
Absolute change  =  B − A        =  +1 point
Relative change  =  (B − A) / A  =  +100%
```

Both describe the **size** of the change. Neither says whether the change is real or luck. That is what the p-value
is for.

---

## Revenue per shopper (guardrail only)

```
                         total revenue in the arm
Revenue per shopper  =  ──────────────────────────
                          shoppers in the arm
```

Shoppers who didn't buy count as RM0. This catches a bundle that sells more often but so cheaply that the shop
takes less money.

---

## P-value: calculation and explanation

### What it means

The p-value answers one question:

> **If A and B were really the same, how likely is a gap at least this large, just by chance?**

- **Small p-value** (e.g. 0.001): a gap this large would be very rare by chance, so the difference is probably real.
- **Large p-value** (e.g. 0.5): a gap this large happens often by chance, so we can't tell.

The p-value doesn't say how big the change is (the rates and the relative change do that), only how sure we are that
it is not luck. The same +100% change can be luck or real depending on how many shoppers were counted:

| Shoppers per arm | Buyers A / B | Relative change | p-value |
|---|---|---|---|
| 100 | 1 / 2 | +100% | 0.56: could easily be luck |
| 1,000 | 10 / 20 | +100% | 0.066: not sure yet |
| 2,000 | 20 / 40 | +100% | 0.009: real |

All p-values are **two-sided**: they test for a difference in either direction. Which direction (B better or B
worse) is read from the rates.

The calculation depends on the kind of shoppers.

### Case 1: twin shoppers (simulator), exact McNemar test

In the simulator each shopper can have a **twin**: an identical copy with the same preferences and the same luck, one
in each arm. Within a pair, the only thing that differs is the page, so the twins can only behave differently because
of the change.

Each pair falls into one of four groups (for question rate, "did it" = asked; for CVR, "did it" = bought):

| | B's twin did it | B's twin didn't |
|---|---|---|
| **A's twin did it** | both: no information | only A |
| **A's twin didn't** | only B | neither: no information |

Only the pairs where the twins **differ** say anything about A vs B. If the page made no difference, each such pair
would go either way with a 50/50 chance, like a coin toss.

```
m = number of pairs where the twins differ
k = the smaller of (only A, only B)

p = 2 × P(k or fewer heads in m fair coin tosses)          (at most 1; p = 1 when m = 0)
```

**Example (question rate):** 100 pairs. Only A's twin asked in 11 pairs, only B's twin in 0.

```
m = 11, k = 0
P(0 heads in 11 tosses) = ½¹¹ = 0.00049
p = 2 × 0.00049 = 0.00098
```

Eleven tosses all landing the same way is very unlikely by chance, so B really does make fewer shoppers ask.

**Counter-example:** only B's twin asked in 2 pairs, only A's in 0. Then m = 2, k = 0, and p = 2 × ½² = **0.5**.
Two coin tosses landing the same way happens half the time, so this says nothing.

Twins need far fewer shoppers than real traffic, because every pair that behaves the same drops out of the noise.

### Case 2: real shoppers, two-proportion z-test

With real traffic, the two arms hold different people, so the test compares the two rates directly:

```
rate A = xA / nA        rate B = xB / nB          (x = shoppers who did it, n = shoppers)

pooled rate = (xA + xB) / (nA + nB)                the rate if A and B were the same

SE = √( pooled × (1 − pooled) × (1/nA + 1/nB) )    how much the gap normally varies by chance

z = |rate B − rate A| / SE                         how many "normal variations" the gap is

p = 2 × (1 − Φ(z))
```

Φ is the standard normal distribution. As a guide: z = 1.96 gives p = 0.05, z = 2.24 gives p = 0.025.

**Example (question rate):** A 40/300 = 13.3%, B 5/300 = 1.7%.

```
pooled = 45 / 600 = 0.075
SE = √(0.075 × 0.925 × (1/300 + 1/300)) = 0.0215
z = (0.133 − 0.017) / 0.0215 = 5.4
p ≈ 0.00000006
```

If nobody asked in either arm, there is nothing to compare and there is no p-value: the result is hold.

### Revenue per shopper: Welch z-test

The same idea for an average instead of a rate:

```
SE = √( variance A / nA + variance B / nB )
z = |mean B − mean A| / SE
p = 2 × (1 − Φ(z))
```

---

## Deciding factor and explanation

### Significance level per look

The cut-off is **p < 0.025** at each look, not 0.05.

```
0.05 (95% confidence)  ÷  2 looks  =  0.025 per look
```

The test may be checked twice. Using 0.05 at both looks would give a change with no effect two chances to win by luck
(about 8% instead of 5%). Splitting 0.05 across the two looks keeps the overall chance of a wrong call at 5%.

### Guardrails

| Change | Guardrail | Allowed to get worse by |
|---|---|---|
| Content fix | Conversion rate | 2 points |
| Content fix | Revenue per shopper | 2% of A |
| Bundle or option | Revenue per shopper | 2% of A |
| Bundle or option | Question rate | 2 points |

A guardrail is **breached** when B is significantly worse than A by more than its allowance. This is a one-sided
test:

```
worse by  =  how much worse B is than A
z         =  (worse by − allowance) / SE
p         =  1 − Φ(z)
breached when p < 0.025
```

**Example:** content fix, 100 shoppers per arm, conversion A 20% → B 15%.

```
worse by = 5 points, allowance = 2 points, SE ≈ 5.4 points
z = (5 − 2) / 5.4 = 0.56
p = 1 − Φ(0.56) = 0.29  →  not breached
```

A 5-point drop with 100 shoppers per arm is within normal chance. At this size, conversion has to drop by about 12
points to breach the guardrail: guardrails catch clear harm, not small slips.

Why they matter:

- A content fix can lower the question rate because shoppers leave silently instead of asking. The conversion
  guardrail catches that.
- A bundle can raise conversion while being priced so low that the shop earns less. The revenue guardrail catches
  that.

### The decision

Checked in this order. The first rule that applies decides:

| Step | Rule | Outcome |
|---|---|---|
| 1 | Any guardrail is breached | **Demote** |
| 2 | Primary metric is better in B, and p < 0.025 | **Promote** |
| 3 | Primary metric is worse in B, and p < 0.025 | **Demote** |
| 4 | Anything else | **Hold**: keep running after look 1; close as **held** after look 2 |

```mermaid
flowchart TD
    C["Compare A and B on every metric<br/>(rates + p-values)"] --> G{"1. Any guardrail breached?<br/>B worse by more than its allowance,<br/>p < 0.025"}
    G -- yes --> DM1(["DEMOTE<br/>it harms something else"])
    G -- no --> SIG{"Primary metric:<br/>p < 0.025?"}
    SIG -- no --> HOLD(["HOLD<br/>not enough evidence"])
    SIG -- yes --> DIR{"Which way?"}
    DIR -- "2. B better" --> PR(["PROMOTE"])
    DIR -- "3. B worse" --> DM2(["DEMOTE<br/>B is worse"])
    HOLD --> LK{"Which look?"}
    LK -- "look 1" --> RUN["Keep running<br/>to 200 per arm"]
    LK -- "look 2" --> HELD(["HELD<br/>A stays live"])

    classDef good fill:#d9f2d9,stroke:#2e8b57,color:#000
    classDef bad fill:#fde2e2,stroke:#c0392b,color:#000
    classDef neutral fill:#eceff1,stroke:#607d8b,color:#000
    class PR good
    class DM1,DM2 bad
    class HOLD,HELD,RUN neutral
```

Explanation:

- **Guardrails come first**, so a strong win on the primary metric can't hide clear harm elsewhere.
- **Promote and demote need the same strength of evidence** (p < 0.025), just in opposite directions. "Demoted"
  means B is shown to be worse; "held" means we can't tell.
- **Hold is not failure.** It means there wasn't enough evidence either way. The live page stays as it is.

### Examples

| Test | Result | Outcome |
|---|---|---|
| Description fix, 100 twin pairs: only A's twin asked in 11 pairs, only B's in 0 | question rate 14% → 3%, p = 0.001, guardrails fine | **Promote** at look 1 |
| Description fix, real traffic: question rate 13.3% → 1.7% (300 per arm) | p ≈ 0.00000006, guardrails fine | **Promote** |
| Content fix that makes more shoppers ask: 1.7% → 13.3% | p < 0.025, B worse | **Demote** |
| Content fix: conversion 20% → 10%, 300 per arm | conversion guardrail breached | **Demote**, even if questions went down |
| Twin pairs: only B's twin asked in 2 pairs, only A's in 0 | p = 0.5 | **Hold**, then **held** if still unclear at 200 |
| New bundle: conversion up with p < 0.001, but revenue per shopper drops a lot | revenue guardrail breached | **Demote** |

### What happens after

| Outcome | The live page | Shoppers' questions |
|---|---|---|
| Promote | B's change goes live | Questions about the new page count again; if shoppers still ask, a new fix can be proposed |
| Demote / held | A stays live | Questions about the current page count again |
