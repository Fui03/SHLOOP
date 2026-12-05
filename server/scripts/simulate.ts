/**
 * Buyer simulator: sends simulated shoppers to the shop, like real traffic. Owner: Jing Min.
 *
 *   1. GET  /api/store                      the live store (to build the buyers; reloaded every batch)
 *   2. POST /api/experiments/assign         the server says which arm each buyer sees (null = no experiment)
 *   3. GET  /api/experiments/:id/store?arm  that arm's store (cached)
 *   4. POST /api/experiments/page-answers   does each page's name + description answer the buyers' needs? (the model
 *                                           when the server has a key, else keyword rules; asked once per page + need)
 *      each buyer shops: view → click → need not answered → ask/leave → basket within budget → add_to_cart → buy
 *   5. POST /api/tracking/events            whole buyers per batch; the server forwards questions to the agent
 *                                           and evaluates running experiments once each arm reaches its threshold
 *
 *   npm run simulate -- --buyers 60 --product W04            questions that start the agent's loop
 *   npm run simulate -- --buyers 100 --product W04 --twins   traffic for the A/B test (twins: one per arm)
 *   npm run simulate -- --forever --every 2 --twins          live traffic until Ctrl+C: --batch new shoppers every
 *                                                            --every seconds, a new seed each round (new people)
 *   options: --seed 42 --batch 25 --api http://localhost:3000
 *            --mix budget_buyer=70,bundle_customiser=15,…   shopper-type weights (e.g. a deals campaign); unlisted → 0
 * The core (shoppers over HTTP) is scripts/lib/traffic.ts, shared with the A/B scenarios in scripts/ab/.
 */
import type { Experiment } from '../src/contracts/index.js';
import { createTraffic, parseMix, summarize } from './lib/traffic.js';

const argv = process.argv.slice(2);
const args: Record<string, string> = {};
argv.forEach((a, i) => {
  if (!a.startsWith('--')) return;
  const next = argv[i + 1];
  args[a.slice(2)] = next && !next.startsWith('--') ? next : 'true';
});
const api = args.api ?? process.env.SHLOOP_API ?? 'http://localhost:3000';
const count = Number(args.buyers ?? 100);
const seed = Number(args.seed ?? 42);
const batch = Number(args.batch ?? 25);
const forever = args.forever === 'true';
const everyMs = Number(args.every ?? 2) * 1000;
const opts = { product: args.product, twins: args.twins === 'true', mix: args.mix ? parseMix(args.mix) : undefined };
const traffic = createTraffic(api, batch);
const who = `${opts.twins ? ' × 2 twins' : ''}${opts.product ? ` on ${opts.product}` : ''}${args.mix ? ` (mix ${args.mix})` : ''}`;

function printTotals() {
  const t = traffic.tally;
  console.log(`posted ${t.events} events · arm A ${t.A} · arm B ${t.B} · not in a test ${t.none} · ${t.asks} questions`);
  console.log(`page checks: ${traffic.judgedBy.llm} by the model, ${traffic.judgedBy.keywords} by keyword rules`);
}

async function once() {
  const store = await traffic.loadStore();
  const people = traffic.shoppers(seed, count, opts);
  const mix = people.filter((b) => !b.id.endsWith('_twin')).reduce<Record<string, number>>((m, b) => ((m[b.type] = (m[b.type] ?? 0) + 1), m), {});
  console.log(`store ${store.store.name} (${store.versionId}) · ${count} buyers${who} ${JSON.stringify(mix)}`);
  await traffic.send(people, seed);
  printTotals();
  for (const e of await traffic.call<Experiment[]>('/experiments')) console.log(summarize(e));
}

/** Live traffic until Ctrl+C: every round is `batch` new shoppers (seed + round), then a pause of `every` seconds. */
async function runForever() {
  let stopping = false;
  let wake = () => {};
  process.on('SIGINT', () => {
    if (stopping) process.exit(130); // second Ctrl+C: leave now
    stopping = true;
    wake();
    console.log('\nstopping after this round (Ctrl+C again to quit now)…');
  });
  const seen = new Map<string, string>(); // experiment id → last printed status: print tests when they start or change
  console.log(`live traffic to ${api}: ${batch} new shoppers${who} every ${everyMs / 1000}s, from seed ${seed}. Ctrl+C to stop.`);
  for (let round = 0; !stopping; round++) {
    const s = seed + round;
    const before = { ...traffic.tally };
    try {
      const store = await traffic.loadStore();
      await traffic.send(traffic.shoppers(s, batch, opts), s);
      const tests = await traffic.call<Experiment[]>('/experiments');
      const running = tests.filter((e) => e.status === 'running').map((e) => `${e.id} A ${e.buyersPerArm?.A ?? 0}/B ${e.buyersPerArm?.B ?? 0}`);
      console.log(`round ${round + 1} · seed ${s} · ${traffic.tally.events - before.events} events · ${traffic.tally.asks - before.asks} questions · live ${store.versionId}${running.length ? ` · running: ${running.join(', ')}` : ''}`);
      for (const e of tests) {
        if (seen.get(e.id) === e.status) continue;
        seen.set(e.id, e.status);
        console.log(`  ${summarize(e)}`);
      }
    } catch (e) {
      // the server may be restarting: keep going, try again next round
      console.warn(`round ${round + 1} failed: ${String(e)} · retrying in ${everyMs / 1000}s`);
    }
    if (!stopping) await new Promise<void>((resolve) => { const t = setTimeout(resolve, everyMs); wake = () => (clearTimeout(t), resolve()); });
  }
  printTotals();
}

(forever ? runForever() : once()).catch((e: unknown) => {
  console.error(`simulate failed: ${String(e)} (is the API running on ${api}?)`);
  process.exit(1);
});
