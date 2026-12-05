# Winter starter dataset

Kabus Travel Wear is a synthetic shop in Puchong. This first pack gives the store, agent, tracking, analytics and dashboard teams a common set of IDs and examples. It assumes unlimited inventory. A purchase is a `buy` event valued in MYR.

## Runtime pack

`PackService.load()` reads these five files together from `data/packs/winter/`. The default pack name is `winter`.

| File | Contents | Integration detail |
| --- | --- | --- |
| [store.json](packs/winter/store.json) | One store | City is Puchong and currency is MYR. |
| [products.json](packs/winter/products.json) | Three individual products and one bundle | Join on `id`. The catalog code such as W01 is in `facts.sku`. B01 contains two W02 turtlenecks via `bundle.items`. |
| [policies.json](packs/winter/policies.json) | Pickup, delivery windows and permitted bundle colours | Use the seller's wording for fulfilment and swap questions. |
| [rules.json](packs/winter/rules.json) | Price floors, discount limit, approval rules and experiment settings | Floors use product IDs. Options carry their own surcharge in MYR. |
| [messages.json](packs/winter/messages.json) | Ten chronological buyer messages from nine customers | Group by `enquiryId`, count distinct `customerId`, and allow `productId: null` for store-wide questions. |

Six different customers ask how warm the Thermal Crew Top is. Its public description omits the warmth detail. The seller's answer is in `thermal_top.facts.warmth`. At the default threshold of five distinct customers, the fifth customer for this topic arrives in `message_08`. The first buyer's follow-up stays in the same enquiry.

## Try the schema

- **Store and dashboard** can use W01 (`thermal_top`, RM39), W02 (`thermal_turtleneck`, RM55), W06 (`ankle_socks`, RM15) and B01 (`thermal_duo`, RM89). The socks have a populated FAQ. W02 has size and colour options. B01 exposes the default bundle configuration.
- **Agent** can post the raw message array to `POST /api/agent/messages` once the agent and store providers are ready. The offline [expected tags](./_truth/winter/message-labels.json) are for scoring only. Keep them out of prompts.
- **Tracking and analytics** can load the [14 baseline events](examples/winter/shop-events.json). Three sessions include one assisted purchase, one abandoned cart and one purchase without an enquiry. Two buyers spent RM54 in total and one session asked. All experiment and arm IDs are null. For `POST /api/tracking/events`, omit each fixture's `id` so tracking assigns its own.
- **Conversation UI** can use the [complete four-turn enquiry](examples/winter/enquiry.json). It links the two buyer turns by message and event ID and preserves the seller replies. The ask events reproduce those same buyer turns. To avoid counting them twice, use either messages or ask events when replaying an enquiry into the agent.

From the repository root, with the server running and the pack-backed store and agent logic enabled:

```sh
curl --fail-with-body -H 'Content-Type: application/json' \
  --data-binary @data/packs/winter/messages.json \
  http://localhost:3000/api/agent/messages
```

The merged scaffold currently serves contract fixtures through its default store provider. Teams can load this pack directly through `PackService` while wiring their modules. The three sessions are integration examples and are too few for an A/B decision.
