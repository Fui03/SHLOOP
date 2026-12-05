# Pipeline event log: `/api/events`

What the loop did, step by step: tagging, triggers, proposals, experiments and new store versions. This is the
pipeline's own log, **not** the shop events table (buyer views and buys are in [tracking.md](tracking.md)).
In memory only; reset on restart. Code: `server/src/common/`.

## `GET /api/events`

| Query param | Default | Notes |
|---|---|---|
| `after` | `0` | Only events with `seq` greater than this; poll with the last `seq` you saw |

**Response `200`:** `{ seq, at, name, payload }[]`, in cause → effect order (each event is logged before its listeners
run).

| `name` | `payload` |
|---|---|
| `agent.message.tagged` | `{ message, tag }` |
| `agent.trigger.reached` | `{ trigger: { id, productId, topic, count, messageIds } }` |
| `agent.proposal.validated` | `{ proposal, verdict }` |
| `agent.proposal.needs_approval` | `{ proposal, verdict }` |
| `agent.proposal.rejected` | `{ proposal, verdict }` |
| `abtest.experiment.started` | `{ experiment }` |
| `abtest.experiment.decided` | `{ experiment, decision }` |
| `store.version.created` | `{ version }` |
| `abtest.experiment.evaluated` | `{ experiment, comparison, decision, final }`: also a first "hold" that keeps the test running |
| `tracking.events.appended` | `{ count, experimentIds }` |
| `tracking.question.asked` | `{ message }`: a shopper's `ask` event, sent to the agent |

A full round, leaving out `agent.message.tagged` and `tracking.*`:

```
agent.trigger.reached → agent.proposal.validated → abtest.experiment.started
   … the test is live; shoppers arrive …
abtest.experiment.evaluated → abtest.experiment.decided → store.version.created
```
