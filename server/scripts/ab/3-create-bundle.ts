/**
 * A/B scenario 3: CREATE A BUNDLE of two products (conversion test, decided on conversion).
 * Some W05 shoppers want long johns + 2 pairs of crew socks (W07): RM83 bought separately, and no set sells them.
 * Arm B adds the set at RM65. Mock data: the bundle price is ours (the seller would set it; add_bundle needs their
 * approval, skipped here with the agent). Run: npm run ab:bundle
 */
import type { StoreView } from '../../src/contracts/index.js';
import { main, type Scenario } from './run-scenario.js';
import { DEALS_CAMPAIGN } from './mix.js';

const setsWith = (view: StoreView, id: string) =>
  view.products.filter((p) => p.components?.slots.some((s) => s.product_id === id));

export const scenario: Scenario = {
  title: '3. Create a bundle',
  story: "Shoppers who want Men's Thermal Long Johns (W05) + 2 pairs of crew socks (W07) pay RM83 separately, more than "
    + 'budget buyers spend; buying only part is worth less to them. Arm B sells the pair as a set at RM65. Traffic is a '
    + 'deals campaign (mostly budget buyers). Expect more shoppers buying in B, and the bundle promoted.',
  product: 'W05',
  seed: 7,
  mix: DEALS_CAMPAIGN,
  patches: [{
    id: 'patch_demo_B05', type: 'add_bundle', target: 'product:B05', sourceRefs: ['catalog:W05', 'catalog:W07'],
    payload: {
      id: 'B05', name: "Men's Base Layer Set (long johns + 2 pairs crew socks)", price: 65,
      items: [{ product_id: 'W05', quantity: 1 }, { product_id: 'W07', quantity: 2 }],
      description: "Our Men's Thermal Long Johns with two pairs of mid-calf wool-blend crew socks. RM83 if bought separately.",
    },
  }],
  show: (view) => {
    const sets = setsWith(view, 'W05');
    return sets.length ? sets.map((p) => `set with W05: ${p.id} "${p.name}" RM${p.base_price}`) : ['no set holds W05: long johns + crew socks cost RM83 separately'];
  },
};

main(scenario, import.meta);
