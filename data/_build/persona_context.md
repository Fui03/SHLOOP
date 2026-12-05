# Excerpt from the team plan, section 6 (How we test a change)

# 6. How we test a change
## Why simulated shoppers
Small stores don’t get enough visitors for normal A/B tests. To detect conversion moving from 3% to 3.6%, you need roughly 14,000 visitors per version, which a small shop might take months to reach.
A topic-level measure is far cheaper. If the share of interested visitors who still have to ask about swaps drops from 30% to 15%, about 120 visitors per version is enough. In the hackathon we use simulated shoppers; in real use, the same decision rule works on these topic-level measures, and the system holds when it isn’t sure.
## What a simulated shopper is
Part
Meaning
Example
Shopper type
Who they are. Results are split by type.
Swap-seeker, simple buyer, budget buyer, browser
Goal
What a successful visit ends with, checked against the final cart
A slice box with mango instead of chocolate
Step budget
How many actions they take before giving up
A simple buyer gives up after 6 steps
Maximum price
The most they will pay
Won’t pay more than $2 extra
Tendency to ask
How likely they are to ask instead of looking
High for swap-seekers
## What we measure
Metric
Type
Meaning
Task completion
Primary
Share of shoppers whose final cart meets their goal
Clarification rate
Guardrail
Share of shoppers who had to ask a question
Abandonment
Guardrail
Share who ran out of steps or left
Completion per shopper type
Guardrail
No shopper type may get worse. This protects simple buyers from a change that only helps swap-seekers.
Order value
Guardrail
The average cart value must not drop
## The decision rule
P(better) is the probability, given the results, that the candidate really does better than the current store on task completion. We calculate it with a simple Bayesian method.
- Promote if P(better) is at least 0.95 and no guardrail metric gets worse.
- Reject if the probability that the candidate is worse is at least 0.8, or a guardrail is breached.
- Hold otherwise. Nothing changes, and the result is logged.
The thresholds live in each store’s rules.json, so every merchant can set how much risk they accept.
## Held-out tests
Held-out shoppers have goals that never appear in the customer messages, such as a swap combination nobody asked about. The agent never sees them. Running them against the winning version shows that the change works beyond the exact cases it was designed from.
Keeping the test fair
- P3 writes the personas without looking at P2’s planned changes, so whoever builds the agent never writes its tests.
- Personas include shoppers a change could hurt, such as simple buyers with little patience.
- Every version gets the same seeded sample of shoppers.
- Shoppers use a different AI model from the agent.
- The grader is plain code, never an AI judge.
- Nobody tweaks the shoppers until their favourite variant wins.
