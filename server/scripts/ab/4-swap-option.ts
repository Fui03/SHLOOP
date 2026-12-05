/**
 * A/B scenario 4: ADD A SWAP OPTION to a bundle (conversion test, decided on conversion).
 * The Legs Warm Set B02 (RM69) is leggings + 2 pairs of ANKLE socks. Some W04 shoppers want leggings + 2 pairs of
 * CREW socks (W07): RM83 separately. Arm B lets them swap each pair of socks in the set.
 * Mock data: crew socks swap in free, as a merchant-approved promotion. The rules list +RM2 a pair; at that price the
 * set costs RM73, above most budget buyers' budget, and conversion barely moves (try it: change the surcharge below).
 * Knee-high socks stay at the listed +RM5. Run: npm run ab:swap
 */
import type { OptionGroup } from '../../src/contracts/index.js';
import { main, productIn, type Scenario } from './run-scenario.js';
import { DEALS_CAMPAIGN } from './mix.js';

const CREW_SURCHARGE = 0; // the rules' listed price is 2.0 per pair (data/packs/winter/rules.json, option_rules B02)
const socks = (slot: string) => ({
  slot, default: 'W06',
  values: [ // a swap value names the item by id, so shoppers know what they get
    { id: 'W06', label: 'Ankle socks', surcharge: 0 },
    { id: 'W07', label: 'Crew socks', surcharge: CREW_SURCHARGE },
    { id: 'W08', label: 'Knee-high socks', surcharge: 5 },
  ],
});
const group: OptionGroup = { id: 'socks', label: 'Socks', type: 'slots', required: false, slots: [socks('socks_1'), socks('socks_2')], max_total_surcharge: 10 };

export const scenario: Scenario = {
  title: '4. Swap option in a bundle',
  story: 'Shoppers who want leggings (W04) + 2 pairs of crew socks pay RM83 separately; the Legs Warm Set B02 (RM69) only '
    + 'comes with ankle socks. Arm B lets them swap the socks in the set. Traffic is a deals campaign (mostly budget '
    + 'buyers). Expect more shoppers buying in B. The effect is smaller than a new bundle: on some seeds it ends held.',
  product: 'W04',
  seed: 11,
  mix: DEALS_CAMPAIGN,
  patches: [{ id: 'patch_demo_B02_socks', type: 'add_option_group', target: 'product:B02', sourceRefs: ['catalog:B02', 'catalog:W07'], payload: group }],
  show: (view) => {
    const b02 = productIn(view, 'B02');
    const swap = b02?.page.option_groups.find((g) => g.type === 'slots');
    return [
      `${b02?.id} "${b02?.name}" RM${b02?.base_price}`,
      swap ? `socks: ${swap.slots![0].values.map((v) => `${v.label} +RM${v.surcharge ?? 0}`).join(' / ')} (each pair)` : 'socks: ankle only, no swap',
    ];
  },
};

main(scenario, import.meta);
