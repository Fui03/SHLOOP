/**
 * Demo A/B tests for `npm run dev:web:fixtures`: four bundle tests, one still running.
 * Each compares version A (the live bundle) with version B (one change). Both arms sell at the bundle's catalog
 * price, so revenue = buys × price. Shapes are the contracts' `Experiment`; numbers are illustrative.
 */
import type { ArmMetrics, BundleComponents, Experiment, Patch, ShopEvent } from '@contracts/index.js';
import { DEMO_PRODUCTS } from './catalog';
import { rng } from './events';

const priceOf = (id: string) => DEMO_PRODUCTS.find((p) => p.id === id)!.base_price;
const componentsOf = (id: string) => DEMO_PRODUCTS.find((p) => p.id === id)!.components!;

/** The live bundle with some slots replaced: version B of a contents test. */
function contentsPatch(bundle: string, replace: Record<string, Partial<BundleComponents['slots'][number]>>): Patch {
  const live = componentsOf(bundle);
  return {
    id: `patch_${bundle.toLowerCase()}_contents`, type: 'update_bundle_components', target: `product:${bundle}`,
    sourceRefs: [`catalog:${bundle}.components`],
    payload: { ...live, slots: live.slots.map((s) => ({ ...s, ...replace[s.slot] })) } satisfies BundleComponents,
  };
}

function arm(arm: 'A' | 'B', bundle: string, sessions: number, buys: number, questions: number): ArmMetrics {
  const views = sessions;
  const clicks = Math.round(sessions * 0.58);
  const addToCarts = Math.round(buys * 1.7);
  const revenue = buys * priceOf(bundle);
  return { arm, sessions, views, clicks, addToCarts, buys, revenue, ctr: clicks / views, cvr: buys / sessions, aov: priceOf(bundle), questionsAsked: questions };
}

function finished(
  id: string, bundle: string, hypothesis: string, patch: Patch, startedAt: string, finishedAt: string,
  a: ArmMetrics, b: ArmMetrics, pBetter: number, pValue: number,
): Experiment {
  const outcome = pBetter >= 0.95 ? 'promote' : 1 - pBetter >= 0.8 ? 'demote' : 'hold';
  const reasons = outcome === 'promote' ? [`P(B beats A on CVR) = ${pBetter.toFixed(2)} >= 0.95`]
    : outcome === 'demote' ? [`P(B worse than A on CVR) = ${(1 - pBetter).toFixed(2)} >= 0.8`]
    : [`P(B beats A on CVR) = ${pBetter.toFixed(2)}: no clear winner`];
  return {
    id, controlVersionId: 'v3', status: outcome === 'promote' ? 'promoted' : outcome === 'demote' ? 'demoted' : 'held',
    sessionsPerArm: 300, seed: 11, startedAt, finishedAt,
    proposal: { id: `prop_${id}`, diagnosisId: `diag_${id}`, hypothesis, patches: [patch], createdAt: startedAt },
    result: { a, b, metric: 'cvr', lift: (b.cvr - a.cvr) / a.cvr, pBetter, pValue },
    decision: { outcome, reasons },
  };
}

export const DEMO_EXPERIMENTS: Experiment[] = [
  {
    id: 'exp_b02_socks', controlVersionId: 'v4', status: 'running', sessionsPerArm: 300, seed: 7,
    startedAt: '2026-11-27T10:00:00+08:00', finishedAt: null, result: null, decision: null,
    proposal: {
      id: 'prop_b02_socks_white', diagnosisId: 'diag_b02_socks', createdAt: '2026-11-27T09:30:00+08:00',
      hypothesis: 'Buyers going to snowy places asked for a lighter second pair. Swapping the grey crew socks for white may sell more Legs Warm Sets.',
      patches: [contentsPatch('B02', { socks_2: { colour: 'white' } })],
    },
  },
  finished('exp_b03_light_black', 'B03',
    'Buyers asked if the Light top could match the black Warm top. A black + black Layer Duo may convert better than black + grey.',
    contentsPatch('B03', { top_light: { colour: 'black' } }),
    '2026-11-18T10:00:00+08:00', '2026-11-25T18:00:00+08:00',
    arm('A', 'B03', 300, 27, 7), arm('B', 'B03', 300, 41, 2), 0.97, 0.041),
  finished('exp_b04_handwarmers', 'B04',
    'Some buyers asked to swap gloves for hand warmers. Testing hand warmers in place of the gloves in the Head-to-Toe Set.',
    contentsPatch('B04', { gloves: { product_id: 'W12', colour: undefined } }),
    '2026-11-10T10:00:00+08:00', '2026-11-17T18:00:00+08:00',
    arm('A', 'B04', 300, 24, 5), arm('B', 'B04', 300, 15, 4), 0.06, 0.12),
  finished('exp_b01_navy', 'B01',
    'Testing one navy top in place of a grey one in the Thermal Duo.',
    contentsPatch('B01', { top_2: { colour: 'navy' } }),
    '2026-11-04T10:00:00+08:00', '2026-11-11T18:00:00+08:00',
    arm('A', 'B01', 300, 30, 9), arm('B', 'B01', 300, 33, 8), 0.65, 0.69),
];

/** Shopper events so far for a running demo test (seeded, so they are the same on every load). */
export function demoExperimentEvents(id: string): ShopEvent[] {
  const exp = DEMO_EXPERIMENTS.find((e) => e.id === id);
  if (!exp || exp.status !== 'running') return [];
  const rand = rng(exp.seed);
  const bundle = exp.proposal.patches[0].target.slice('product:'.length);
  const price = priceOf(bundle);
  const rates = { A: { click: 0.56, cart: 0.28, buy: 0.5 }, B: { click: 0.58, cart: 0.33, buy: 0.52 } };
  const events: ShopEvent[] = [];
  let n = 0;
  for (const armId of ['A', 'B'] as const) {
    for (let s = 0; s < 184; s++) {
      const sessionId = `${id}_${armId}_${s}`;
      const day = 27 + Math.floor((s / 184) * 7);
      const date = day <= 30 ? `2026-11-${day}` : `2026-12-0${day - 30}`;
      const at = `${date}T${String(9 + (s % 12)).padStart(2, '0')}:${String((s * 7) % 60).padStart(2, '0')}:00+08:00`;
      const push = (type: ShopEvent['type']) => events.push({
        id: `${id}_ev_${++n}`, sessionId, personaId: `p_${s % 40}`, experimentId: id, arm: armId,
        type, productId: bundle, value: type === 'buy' ? price : 0, at,
      });
      const r = rates[armId];
      push('view');
      if (rand() >= r.click) continue;
      push('click');
      if (rand() >= r.cart) continue;
      push('add_to_cart');
      if (rand() >= r.buy) continue;
      push('buy');
    }
  }
  return events;
}
