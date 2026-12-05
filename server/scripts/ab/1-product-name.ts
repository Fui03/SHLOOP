/**
 * A/B scenario 1: change a product's NAME (clarity test, decided on the question rate).
 * W04 shoppers want to know the size or the care before buying; today neither the name nor the description says.
 * Arm B's name carries both, from the catalog (W04.size_rule, W04.care). Run: npm run ab:name
 */
import { main, productIn, type Scenario } from './run-scenario.js';

export const scenario: Scenario = {
  title: '1. Product name',
  story: 'W04 shoppers ask which size to take and how to wash it. Arm B puts both in the product name, which every '
    + 'shopper reads. With keyword rules, expect fewer questions in B and the change promoted. With the model judging '
    + 'pages, expect held: a name has no room for the fit or "no tumble dryer", so the model says neither is answered.',
  product: 'W04',
  seed: 7,
  patches: [{
    id: 'patch_demo_W04_name', type: 'update_content', target: 'product:W04', sourceRefs: ['catalog:W04.size_rule', 'catalog:W04.care'],
    payload: { field: 'name', value: 'Fleece-lined Leggings · Sizes S–XL by Waist · Machine Wash Cold' },
  }],
  show: (view) => [`name: "${productIn(view, 'W04')?.name}"`],
};

main(scenario, import.meta);
