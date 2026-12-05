# Shopper simulator

## Overview

The simulator creates fake shoppers who visit the shop like real people: they look at a product, maybe click, maybe
ask a question, choose what to buy within their budget, and buy or leave. It gives the A/B test traffic to judge
before the shop has real shoppers.

Each simulated shopper:

1. **is someone**: a shopper type with their own budget, wishes and habits (how curious, how likely to ask…);
2. **lands on one product page** and reads only its **name and description**;
3. **wants to know one thing** before buying (size, material, care…). If the page doesn't say, they may ask, carry
   on, or leave;
4. **picks the best basket they can afford** (one item, several items, or a set), or leaves;
5. **buys or abandons the cart**.

Every step produces an event (`view`, `click`, `ask`, `add_to_cart`, `buy`, `leave`), sent to the server like real
traffic. The A/B test then counts these events exactly as it would count real shoppers (see
[evaluation-metrics.md](evaluation-metrics.md)).

```mermaid
flowchart LR
    S["Create shoppers<br/>(type, budget, wishes,<br/>habits, one need)"] --> AS["Server assigns<br/>each one an arm<br/>(A or B)"]
    AS --> P["Shopper reads their arm's page<br/>(name + description only)"]
    P --> V["Visit: view → click → doubt<br/>→ choose a basket → buy or leave"]
    V --> E["Events sent to the server<br/>(view, click, ask,<br/>add_to_cart, buy, leave)"]
    E --> AG["Agent: counts the questions"]
    E --> AB["A/B test: counts finished<br/>shoppers, evaluates at<br/>100 and 200 per arm"]
```

Everything is **seeded**: the same seed gives the same shoppers making the same choices, so a run can be repeated.

**The key rule: demand is the same in both arms.** A shopper's wishes, budget and habits never depend on the arm.
Only the page they see differs, so any difference between A and B comes from the page.

---

## Who a shopper is

### Shopper types

Each shopper is drawn as one of five types. A type gives **ranges**; each shopper draws their own value inside each
range, so no two shoppers of a type are exactly alike.

| Type | Share | Curiosity (clicks through) | Asks when unsure | Buys without an answer | Checks out | Budget |
|---|---|---|---|---|---|---|
| Window shopper | 55% | 5–25% | 0–2% | 0–20% | 5–15% | 0.8–1.2 × price of what they want |
| Simple buyer | 15% | 60–90% | 5–15% | 60–90% | 70–90% | 1.2–2.0 × that price |
| Unsure buyer | 15% | 60–90% | 50–70% | 20–40% | 60–80% | 1.2–1.8 × that price |
| Budget buyer | 8% | 50–80% | 20–40% | 30–60% | 60–80% | RM60–75 fixed |
| Bundle customiser | 7% | 70–90% | 50–70% | 10–30% | 70–90% | 1.3–1.8 × that price |

Each shopper also draws:

| Trait | Meaning | Range |
|---|---|---|
| Value markup | How much more than the price an item is worth to them | 0–10% (window) up to 20–50% (simple) |
| Bundle bonus | Extra value (RM) of getting everything as one set | RM0 (window) up to RM3–6 (customiser) |
| Wants several | Chance they want more than one item | 0% (window), 10% (simple), 20% (unsure), 50% (customiser), 90% (budget) |
| Partial value | What part of an item's value is left when they can only get part of what they want | 40–80% (budget), 60–90% (customiser), 100% for others |

A **campaign mix** can change the shares. The bundle and swap scenarios use a deals campaign: 70% budget buyers,
15% bundle customisers, 5% each of the rest.

### What they want

A shopper lands on one item. Most want just that item. Those who want several pick a **wish group** that holds
their item:

| Wish group | Items | Bought separately |
|---|---|---|
| A set the shop already sells, e.g. Legs Warm Set B02 | leggings + 2 pairs of ankle socks | its items' prices |
| Mock demand: long johns + crew socks | W05 + 2 × W07 | RM49 + 2 × RM17 = RM83 |
| Mock demand: leggings + crew socks (weight 2) | W04 + 2 × W07 | RM49 + 2 × RM17 = RM83 |

The mock demand groups exist whether or not the shop sells them as a set. That is what lets a new bundle or a swap
option change whether someone buys.

### What they need to know

Each shopper has **one need**, chosen from the things the product's catalog can really answer, so a true answer
always exists and the seller could write it down:

| Need | The shopper wants to know | Example products |
|---|---|---|
| Size | Which size, how it fits | tops, leggings, jackets |
| Material | What it's made of (or "does it contain wool?") | socks, beanie, base layers with wool grades |
| Warmth | How warm, what weather | jackets, gloves |
| Care | How to wash or store it | base layers, socks |
| Ingredients | Allergens, gelatine… | (cake pack) |
| Lead time | How many days ahead to order | (cake pack) |

A product with none of these (e.g. hand warmer packs) raises no doubts.

---

## A visit, step by step

Every decision compares a **die** (a random number between 0 and 1) with one of the shopper's rates:

```
the shopper does it  ⇔  die < rate
```

All dice of a visit are thrown at the start, in a fixed order: browse, ask, (wait, no longer used), tolerate,
ask-bundle, checkout, phrasing.

```mermaid
flowchart TD
    V(["1. VIEW the product"]) --> B1{"browse die<br/>&lt; curiosity?"}
    B1 -- no --> L1["LEAVE<br/>just browsing"]
    B1 -- yes --> C["2. CLICK<br/>reads name + description"]
    C --> D{"3. Does the page<br/>answer their need?"}
    D -- "yes, or no need" --> CH
    D -- no --> Q{"ask die &lt;<br/>asks when unsure?"}
    Q -- yes --> ASK["ASK their question<br/>(nobody replies)"]
    Q -- no --> T
    ASK --> T{"Still don't know.<br/>tolerate die &lt;<br/>buys without an answer?"}
    T -- no --> L2["LEAVE<br/>unclear: need"]
    T -- yes --> CH["4. CHOOSE<br/>best basket within budget"]
    CH --> W{"Wants several items,<br/>no affordable basket<br/>gets them all?"}
    W -- "yes, and ask-bundle die<br/>&lt; asks when unsure" --> BQ["ASK<br/>Is there a bundle price?"]
    W -- otherwise --> WO
    BQ --> WO{"Best basket<br/>worth it?<br/>(score &gt; 0)"}
    WO -- no --> L3["LEAVE<br/>over budget / not worth it"]
    WO -- yes --> CART["5. ADD TO CART"]
    CART --> CO{"checkout die &lt;<br/>checks out?"}
    CO -- yes --> BUY(["BUY"])
    CO -- no --> L4["LEAVE<br/>cart abandoned"]

    classDef leave fill:#fde2e2,stroke:#c0392b,color:#000
    classDef buy fill:#d9f2d9,stroke:#2e8b57,color:#000
    classDef ask fill:#fff3cd,stroke:#b8860b,color:#000
    class L1,L2,L3,L4 leave
    class BUY buy
    class ASK,BQ ask
```

Red boxes end the visit with a leave, green with a buy; yellow boxes are questions (recorded, never answered).

**Nobody replies to questions.** The shop has no reply bot and the seller doesn't answer, so asking doesn't help
the shopper: they still don't know, and they decide exactly as if they hadn't asked. Asking only matters because the
question is recorded, counted by the A/B test (question rate) and sent to the agent.

**Example:** an unsure buyer wants to know the leggings' size, and the description doesn't say.

| | Asks? | Buys without an answer? | Result |
|---|---|---|---|
| Arm A (no sizing) | yes, "Which size should I get?" | only if tolerate die < 20–40% | usually **leaves** |
| Arm B (description gives sizing) | no need, the page answers it | not needed | goes on to choose and **buys** if it's worth it |

So a description that answers the question lowers the question rate **and** raises conversion.

A shopper is **finished** once they buy or leave. Every visit ends one of those two ways.

### Their question, in their own words

Each need has four phrasings, picked by the phrasing die. Three mention the page, one is a plain question:

| Need | Example phrasings |
|---|---|
| Size | "The description doesn't mention sizing. Which size should I get for Fleece-lined Leggings?" · "Hi, what size should I take in Fleece-lined Leggings? I'm usually an M." |
| Care | "Can it go in the washing machine? The page says nothing about washing." · "Can I machine wash Fleece-lined Leggings?" |
| Material | "What material is this? The page says nothing about it." · "What is Thermal Crew Top made of?" |

These questions go to the agent like real ones, so the simulator also drives the agent's loop: enough shoppers asking
the same kind of question about a product starts a new proposal.

---

## Choosing a basket

The shopper looks at every basket that gives them some of what they want and costs no more than their budget:

- **one item** (with as many units as they want of it), e.g. leggings only;
- **all items separately**, e.g. long johns + 2 pairs of socks at RM83;
- **a set** on this arm's page that holds everything they want, as it comes or with a **swap** the page offers
  (e.g. crew socks instead of ankle socks), at the swap's surcharge.

Each basket gets a score, and they take the highest:

```
item value      =  item price × (1 + value markup)
                   × partial value      (only when the basket lacks part of what they want)

score           =  Σ value of the wanted items it covers  −  basket price  +  bundle bonus (sets only)
```

- A basket that costs more than their budget isn't considered.
- If the best score is 0 or less, they leave: nothing is worth the money.

```mermaid
flowchart LR
    A["List the baskets:<br/>• one item<br/>• all items separately<br/>• a set on this arm's page<br/>(with swaps if offered)"] --> B{"Price ≤ budget?"}
    B -- no --> X["Dropped"]
    B -- yes --> S["Score =<br/>value of wanted items covered<br/>− price + bundle bonus"]
    S --> H["Take the highest score"]
    H --> Z{"Score &gt; 0?"}
    Z -- yes --> CART(["Add to cart"])
    Z -- no --> L(["Leave"])
```

### Worked example: a new bundle

A budget buyer lands on long johns (W05) and wants long johns + 2 pairs of crew socks (RM83 separately). Their
draws: budget RM70, value markup 20%, partial value 0.6, bundle bonus RM3.

| Basket | Price | Score | Arm A (no set) | Arm B (set B05 at RM65) |
|---|---|---|---|---|
| Long johns only | RM49 | 49 × 1.2 × 0.6 − 49 = **−13.72** | ✓ | ✓ |
| Crew socks only (2 pairs) | RM34 | 34 × 1.2 × 0.6 − 34 = **−9.52** | ✓ | ✓ |
| All separately | RM83 | over budget | ✗ | ✗ |
| Set B05 | RM65 | 83 × 1.2 − 65 + 3 = **+37.60** | — | ✓ |

- **Arm A:** the best score is negative, so they may ask "Is there a bundle price…?" and then leave (not worth it).
- **Arm B:** the set scores +37.60, so they add it to the cart and buy if their checkout die allows.

This one shopper is the difference the bundle test measures.

---

## Does the page answer their need?

The shopper reads **only the product's name and description**. FAQs, info blocks, option lists and the catalog's
hidden attributes are not read, so adding an FAQ changes nothing for them.

Whether the text answers a need is decided once per (page text, need) and remembered, so every shopper who sees the
same text gets the same answer. Two judges:

### Keyword rules (default)

Strict word patterns. Vague wording doesn't count:

| Need | Counts as answered | Doesn't count |
|---|---|---|
| Size | "Sizes S to XL", "between sizes", "true to size", "68 cm" | "the size of a water bottle" |
| Material | a named fibre ("merino", "wool-blend", "cotton"), "made of…" | "soft fabric", "premium material" |
| Warmth | "rated to −5°C", "windproof", "waterproof" | "top-rated" |
| Care | "machine wash", "tumble", "store flat", "keeps for" | "available in store" |
| Ingredients | a named ingredient or allergen ("nuts", "gelatine", "halal") | "the set contains two pairs" |
| Lead time | "order 3 days ahead", "pre-order", "lead time" | — |

### Model judge (when the server has an API key)

The model gets the page text and the shopper's question and must answer yes or no, **quoting the exact words that
answer it**. A "yes" whose quote isn't on the page counts as "no", so the model can't invent an answer. If the model
call fails, the keyword rules are used instead.

The model is stricter than the keywords on short text. For example, a product name with "Sizes S–XL · Machine Wash
Cold" passes the keyword rules, but the model says it doesn't really explain the fit.

---

## Twins

With `--twins`, every shopper gets an identical twin: the same type, budget, wishes, rates **and the same dice**.
The server puts one twin in each arm.

```mermaid
flowchart LR
    P["One shopper<br/>(traits + 7 dice)"] --> TA["Twin in arm A<br/>sees the current page"]
    P --> TB["Twin in arm B<br/>sees the changed page"]
    TA --> R{"Same outcome?"}
    TB --> R
    R -- "yes (both asked, both bought…)" --> N["No information:<br/>the pair drops out"]
    R -- "no" --> Y["The page made the difference:<br/>counts for A or for B"]
```

Same person, same luck, different page: any difference is caused by the page.

Why the dice are thrown up front: if dice were thrown only when a decision is reached, a twin who asks a question
would use up a die that the other twin doesn't, and every later decision (including checkout) would get a different
die. Twins would then split for no reason but bad bookkeeping. With all seven dice thrown at the start, the same
decision always gets the same die.

Twins make the test much more sensitive: pairs that behave the same carry no information and drop out, and only the
pairs where the page made a difference are counted (see the McNemar test in
[evaluation-metrics.md](evaluation-metrics.md#case-1-twin-shoppers-simulator-exact-mcnemar-test)). Real shoppers have
no twins, so real traffic needs many more shoppers to see the same effect.

**Example:** with a page that changes nothing shoppers read (an FAQ), 0 of 200 twin pairs behave differently, so the
test always ends held. With a description that adds sizing and care, A's twins ask in 11 pairs and B's in none: the
change is promoted.

---

## How shoppers flow through the server

The simulator talks to the server only through its API, like real traffic. For each batch of shoppers (25 by
default):

```mermaid
sequenceDiagram
    autonumber
    participant Sim as Simulator
    participant AB as Server: A/B test
    participant J as Server: page judge
    participant T as Server: events table
    participant Ag as Server: agent

    loop every batch of 25 shoppers
        Sim->>AB: which arm for each shopper?
        AB-->>Sim: arm A, arm B, or no test (twins go to opposite arms)
        Sim->>AB: load each arm's page (once per arm)
        Sim->>J: does this page answer this need? (once per page + need)
        J-->>Sim: yes / no (keyword rules, or the model)
        Note over Sim: each shopper's visit runs on their arm's page
        Sim->>T: all the batch's events
        T->>Ag: each question
        T->>AB: new events for the test
        Note over AB: count finished shoppers per arm<br/>evaluate at 100 and 200 per arm
    end
```

A shopper who lands on a product with no running test sees the live store and isn't counted in any test.

The live store is reloaded every batch: if a test is promoted in the middle of a run, later shoppers see the new
page.

---

## Running it

| Command | What it does |
|---|---|
| `npm run simulate -- --buyers 60 --product W04` | 60 shoppers on the leggings: questions that start the agent's loop |
| `npm run simulate -- --buyers 100 --product W04 --twins` | 100 twin pairs for a running A/B test |
| `npm run simulate -- --forever --every 2 --twins` | Live traffic until Ctrl+C: a new group of shoppers every 2 seconds |
| `npm run ab:name` | Scenario 1: W04's name gains sizes and care (clarity test) |
| `npm run ab:description` | Scenario 2: W01's description gains size, wool and care (clarity test) |
| `npm run ab:bundle` | Scenario 3: new set B05, long johns + 2 crew socks at RM65 (conversion test) |
| `npm run ab:swap` | Scenario 4: B02's ankle socks swappable for crew socks (conversion test) |

Options: `--seed` (which group of people), `--batch` (shoppers per request), `--mix budget_buyer=70,…` (shopper-type
shares), `--api` (server address).

**Seeds are people.** The same seed always produces the same shoppers. Sending the same seed again into a running
test adds no new shoppers (they are already counted); use a new seed for new people. `--forever` uses a new seed every
round.

### How reliable the scenarios are

Over 200 different seeds each, with keyword rules (percentages rounded):

| Scenario | Twins | Independent shoppers |
|---|---|---|
| 1. Product name | promoted 100% | promoted 100% |
| 2. Product description | promoted 100% | promoted 100% |
| 3. New bundle | promoted 100% | promoted 77%, held 24% |
| 4. Swap option | promoted 59%, held 41% | promoted 21%, held 79% |
| A page change shoppers can't see (FAQ) | held 100% | held 93%, demoted 6%, promoted 2% |

The swap has the smallest effect: on some seeds it doesn't reach significance within 200 pairs.

---

## What the simulator doesn't model

| Not modelled | Effect |
|---|---|
| Replies to questions | Nobody answers: a shopper who asks decides without the answer, like one who didn't ask |
| FAQs, info blocks, options text, photos, reviews | Shoppers read only the name and description |
| Several visits, returning shoppers | One visit per shopper |
| Time of day, weekdays, paydays, festive seasons | Every batch is the same mix of people |
| Browsing other products | A shopper sees their landing item and the items in their basket only |
| Real price sensitivity | Value is price × a markup, with a fixed budget per shopper |

The numbers in the shopper types are a starting point. They should be tuned against real traffic when the shop has
some.
