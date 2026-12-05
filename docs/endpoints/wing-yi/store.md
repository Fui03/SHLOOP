# Store: `/api/store`

The shop as buyers and the agent see it: store profile, products (with their pages, options and FAQs), policies and
store-wide page content, plus the history of changes. Code: `server/src/store/`. Other modules use it through the
`StoreApi` token.

> **Currently wired to `FakeStoreApi`:** 3 products (B01, W01, W06) from `contracts/fixtures/store-view.json`, and
> `preview` returns the live store unchanged. Switching to `StoreService` (the whole winter pack, with patches applied)
> is one line in `store.module.ts`.

## `StoreView` (the response of most store endpoints)

| Field | Type | Notes |
|---|---|---|
| `versionId` | string | `v0` at start; `v1`, `v2` … after each promoted change |
| `store` | `{ id, name, tagline?, city?, state?, currency }` | |
| `products` | `Product[]` | See below |
| `policies` | `{ id, title, text }[]` | |
| `storePage` | `{ faq: FaqItem[], info_blocks: InfoBlock[], notices?: Notice[] }` | Store-wide content |

`Product`: `id`, `slug`, `name`, `category`, `base_price` (RM), `status`, `page` (`title`, `subtitle`, `description`,
`option_groups`, `info_blocks`, `faq`, `notices`), `components` (sets only: the slots and what they contain),
`attributes` (catalog facts, e.g. `grade_prices`), `stock`. The shapes follow `data/SCHEMA.md`.

---

## `GET /api/store`: the live store

**Response `200`:** `StoreView`.

```json
{ "versionId": "v0",
  "store": { "id": "winter", "name": "Kabus Travel Wear", "tagline": "Thermals and winter layers for Malaysians heading somewhere cold",
             "city": "Puchong", "state": "Selangor", "currency": "MYR" },
  "products": [ { "id": "B01", "slug": "thermal-duo", "name": "Thermal Duo (2 Warm tops)", "base_price": 89, … } ],
  "policies": [ … ], "storePage": { "faq": [], "info_blocks": [], "notices": [] } }
```

## `GET /api/store/products`: all products

**Response `200`:** `Product[]`.

## `GET /api/store/products/:id`: one product

| Path param | Example |
|---|---|
| `id` | `B01` |

**Response `200`:** `Product`. **`404`** `{ "message": "no product NOPE", … }` when the id doesn't exist.

## `POST /api/store/preview`: the store with changes applied, without saving

Used for arm B of an experiment.

**Body:** `{ "patches": Patch[] }`

`Patch`: `{ id, type, target, payload, sourceRefs }`

| `type` | `payload` |
|---|---|
| `update_content` | `{ field: "name" \| "title" \| "subtitle" \| "description", value }` |
| `add_faq` | `FaqItem` `{ id, q, a, sourceRefs }` |
| `add_info_block` | `InfoBlock` `{ id, title, rows?, text?, sourceRefs }` |
| `add_option_group` | `OptionGroup` (same id replaces the existing group) |
| `add_bundle` | `{ id, name, items: { product_id, quantity }[], price }` (not applied yet) |
| `update_bundle_components` | `BundleComponents` (not applied yet) |
| `draft_policy` | `{ title, text }`: never applied; it goes to the merchant |

`target` is `store`, `product:<id>` or `category:<id>`.

**Response `201`:** `StoreView` with `versionId` like `v0+preview`.

```bash
curl -X POST localhost:3000/api/store/preview -H 'content-type: application/json' \
  -d '{"patches":[{"id":"p1","type":"update_content","target":"product:W01","payload":{"field":"description","value":"New text"},"sourceRefs":[]}]}'
```

## `GET /api/store/versions`: change history

**Response `200`:** `StoreVersion[]`: `{ id, parentId, createdAt, patches, reason }`. A new version is created when an
experiment is promoted (`reason: "experiment exp_3f9a1c_001 promoted"`). Empty at start.

## `POST /api/store/versions/:id/rollback`: go back to a version

| Path param | Example |
|---|---|
| `id` | `v0` |

**Response `201`:** the `StoreView` after the rollback. In `StoreService`, rolling back to `v0` works today; other
versions are a TODO.
