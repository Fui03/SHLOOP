/**
 * A/B scenario 2: change a product's DESCRIPTION (clarity test, decided on the question rate).
 * W01 shoppers want the size, the material or the care; the description says none of them.
 * Arm B's description adds all three, from the catalog (W01.size_rule, W01.wool, W01.care). Run: npm run ab:description
 */
import { main, productIn, type Scenario } from './run-scenario.js';

export const scenario: Scenario = {
  title: '2. Product description',
  story: 'W01 shoppers ask about size, wool and washing. Arm B adds sizing, material and care to the description. '
    + 'Expect fewer questions in B, and the change promoted.',
  product: 'W01',
  seed: 7,
  patches: [{
    id: 'patch_demo_W01_description', type: 'update_content', target: 'product:W01',
    sourceRefs: ['catalog:W01.size_rule', 'catalog:W01.wool', 'catalog:W01.care'],
    payload: {
      field: 'description',
      value: 'Our everyday base layer. Soft, stretchy and snug so it traps warm air. Pick the grade for the coldest weather '
        + 'you expect. Sizes XS to XXL: take your usual size for a snug fit; between sizes, take the bigger one to wear it '
        + 'on its own, the smaller one for a base layer. Light and Warm grades have no wool; Extra and Ultra contain merino. Machine wash cold, inside out; '
        + 'no tumble dryer.',
    },
  }],
  show: (view) => [`description: "${productIn(view, 'W01')?.page.description}"`],
};

main(scenario, import.meta);
