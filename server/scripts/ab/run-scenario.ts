/**
 * Runs one A/B scenario end to end against the API, skipping the agent (no diagnose, propose or validate):
 *   1. create a test from a hand-written proposal      POST /api/experiments
 *   2. show what arm A and arm B display               GET  /api/experiments/:id/store?arm=A|B
 *   3. send twin shoppers in rounds until it decides   (scripts/lib/traffic.ts, like npm run simulate)
 *   4. print the evaluation: every metric, A vs B, and the decision with its reasons
 * Owner: Jing Min. Scenarios: scripts/ab/1-…4-*.ts. Options: --api, --seed, --pairs 50 (per round), --rounds 6.
 */
import path from 'node:path';
import type { Experiment, MetricTest, Patch, Proposal, StoreView } from '../../src/contracts/index.js';
import { inExperiment } from '../../src/abtest/logic/live.js';
import { createTraffic } from '../lib/traffic.js';

export interface Scenario {
  title: string; // "1. Product name"
  story: string; // what changes and what we expect, in a sentence or two
  product: string; // the item page the shoppers land on
  patches: Patch[];
  show: (view: StoreView) => string[]; // what a shopper sees that this test changes
  seed: number;
  mix?: Record<string, number>; // shopper-type weights for this traffic; default: the normal mix
}

const FINAL = ['promoted', 'demoted', 'held'];
const LABEL: Record<string, string> = { question_rate: 'question rate', cvr: 'conversion', revenue_per_session: 'revenue / shopper' };

const argv = process.argv.slice(2);
const arg = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] ?? 'true' : undefined; };

function fmt(t: MetricTest): string {
  const v = (x: number) => (t.metric === 'revenue_per_session' ? `RM${x.toFixed(2)}` : `${(x * 100).toFixed(1)}%`);
  const p = t.pValue === null ? 'p n/a' : `p ${t.pValue.toPrecision(2)}`;
  const pairs = t.discordant ? ` · pairs where only B did better ${t.discordant.bWins}, only A ${t.discordant.aWins}` : '';
  return `${(LABEL[t.metric] ?? t.metric).padEnd(18)} A ${v(t.a).padStart(8)}   B ${v(t.b).padStart(8)}   ${p} (${t.method})${pairs}`;
}

export async function runScenario(s: Scenario): Promise<Experiment> {
  const api = arg('api') ?? process.env.SHLOOP_API ?? 'http://localhost:3000';
  const seed = Number(arg('seed') ?? s.seed);
  const pairs = Number(arg('pairs') ?? 50);
  const rounds = Number(arg('rounds') ?? 6);
  const traffic = createTraffic(api);
  console.log(`\n━━ A/B scenario ${s.title} ━━\n${s.story}\n`);

  // 0. no other running test may take these shoppers: the first running test on their item gets them
  const live = await traffic.loadStore().catch(() => {
    throw new Error(`no API at ${api}: start it with npm run dev`);
  });
  const blocking: Experiment[] = [];
  for (const e of await traffic.call<Experiment[]>('/experiments')) {
    if (e.status !== 'running') continue;
    const armB = await traffic.call<StoreView>(`/experiments/${e.id}/store?arm=B`);
    if (inExperiment(e.targets ?? [], s.product, armB)) blocking.push(e);
  }
  // no way around it: a test on the same product would queue behind this one, and on a bundle it would get no
  // shoppers (the first running test on their item takes them)
  if (blocking.length) {
    const who = blocking.map((e) => `${e.id} on ${e.targets?.join(',')}${e.proposal.diagnosisId === 'manual' ? '' : ', started by the agent from questions shoppers asked'}`);
    throw new Error(`a running test already takes ${s.product} shoppers (${who.join('; ')}).\n`
      + '  Tests live in the server\'s memory: restart it for a clean run (Ctrl+C in the npm run dev terminal, then npm run dev).');
  }

  // 1. the test, from a hand-written proposal (the agent is skipped)
  const proposal: Proposal = {
    id: `prop_demo_${s.product}_${Date.now()}`, diagnosisId: 'manual', createdAt: new Date().toISOString(),
    hypothesis: s.story, patches: s.patches,
  };
  let exp = await traffic.call<Experiment>('/experiments', { proposal });
  console.log(`1. Test created: ${exp.id} · ${exp.status} · kind ${exp.kind} (decided on ${exp.kind === 'clarity' ? 'question rate' : 'conversion'}) · targets ${exp.targets?.join(', ')} · ${exp.threshold} finished shoppers per arm per look`);
  if (exp.status !== 'running') throw new Error(`the test is ${exp.status}, not running`);

  // 2. what each arm shows
  const [a, b] = await Promise.all([traffic.call<StoreView>(`/experiments/${exp.id}/store?arm=A`), traffic.call<StoreView>(`/experiments/${exp.id}/store?arm=B`)]);
  console.log(`2. What the shoppers see (live store ${live.versionId}):`);
  for (const [arm, view] of [['A (control)', a], ['B (change) ', b]] as const) s.show(view).forEach((line, i) => console.log(`   ${i ? ' '.repeat(arm.length) : arm}  ${line}`));

  // 3. twin traffic until the test decides
  console.log(`3. Twin shoppers on ${s.product}: ${pairs} pairs per round, seed ${seed}${s.mix ? `, mix ${Object.entries(s.mix).map(([k, v]) => `${k} ${v}`).join(', ')}` : ', normal mix'}`);
  for (let round = 0; round < rounds && !FINAL.includes(exp.status); round++) {
    await traffic.loadStore();
    await traffic.send(traffic.shoppers(seed + round, pairs, { product: s.product, twins: true, mix: s.mix }), seed + round);
    exp = await traffic.call<Experiment>(`/experiments/${exp.id}`);
    const look = exp.evaluations && !FINAL.includes(exp.status) ? ` · look ${exp.evaluations}: not decided yet, one more look at ${2 * (exp.threshold ?? 100)} per arm` : '';
    console.log(`   round ${round + 1}: finished A ${exp.buyersPerArm?.A ?? 0} / B ${exp.buyersPerArm?.B ?? 0} · ${exp.status}${look}`);
  }

  // 4. the evaluation
  console.log(`4. Result: ${exp.status.toUpperCase()}`);
  const tests = exp.result?.tests ?? {};
  const primary = exp.result?.primary;
  for (const t of Object.values(tests)) if (t) console.log(`   ${fmt(t)}${t.metric === primary ? '   ← decides' : ''}`);
  for (const reason of exp.decision?.reasons ?? []) console.log(`   · ${reason}`);
  if (!FINAL.includes(exp.status)) console.log(`   still ${exp.status} after ${rounds} rounds: run again with --rounds ${rounds * 2}`);
  const after = await traffic.loadStore();
  console.log(exp.status === 'promoted'
    ? `   The change is live: store ${live.versionId} → ${after.versionId}.`
    : `   The live store is unchanged (${after.versionId}).`);
  console.log(`   Page checks: ${traffic.judgedBy.llm} by the model, ${traffic.judgedBy.keywords} by keyword rules · ${traffic.tally.events} events posted\n`);
  return exp;
}

/** Run the scenario when its file is the one started (npm run ab:…), not when another script imports it. */
export function main(s: Scenario, meta: ImportMeta): void {
  if (!process.argv[1] || path.resolve(process.argv[1]) !== meta.filename) return;
  runScenario(s).catch((e: unknown) => {
    console.error(`\n✗ ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });
}

/** Helpers for the scenarios' `show`. */
export const productIn = (view: StoreView, id: string) => view.products.find((p) => p.id === id);
