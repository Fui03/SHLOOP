/**
 * Simulated shoppers over HTTP, shared by scripts/simulate.ts and the A/B scenarios in scripts/ab/. Owner: Jing Min.
 * Talks to the server only through its API, like real traffic: the server assigns arms, judges pages, records events.
 */
import type { Arm, Experiment, StoreView } from '../../src/contracts/index.js';
import { BUYER_TYPES, makeBuyers, runBuyer, withTwins, type Buyer } from '../../src/abtest/logic/buyers.js';
import { keywordJudge, type Need, type PageJudge } from '../../src/abtest/logic/needs.js';

export interface ShopperOptions {
  product?: string; // send every shopper to this item's page
  twins?: boolean; // two copies of each shopper, one per arm
  mix?: Record<string, number>; // shopper-type weights for this traffic (e.g. a deals campaign); others → 0
}

/** "budget_buyer=70,bundle_customiser=15" → { budget_buyer: 70, bundle_customiser: 15 }. */
export function parseMix(text: string): Record<string, number> {
  const mix = Object.fromEntries(text.split(',').map((kv) => kv.split('=')).map(([k, v]) => [k.trim(), Number(v)]));
  for (const [k, v] of Object.entries(mix)) {
    if (!BUYER_TYPES[k]) throw new Error(`--mix: unknown shopper type ${k} (${Object.keys(BUYER_TYPES).join(', ')})`);
    if (!(v >= 0)) throw new Error(`--mix: ${k} needs a number ≥ 0`);
  }
  return mix;
}

export function createTraffic(api: string, batch = 25) {
  async function call<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${api}/api${path}`, body === undefined ? undefined : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${res.status} ${path}: ${await res.text()}`);
    return (await res.json()) as T;
  }

  const views = new Map<string, StoreView>(); // experimentId:arm → that arm's store (fixed for the test's life)
  let current: StoreView | undefined; // the live store, reloaded every batch: a test can be promoted mid-run
  const viewFor = async (experimentId: string | null, arm: Arm | null) => {
    if (!experimentId || !arm) return current!;
    const key = `${experimentId}:${arm}`;
    if (!views.has(key)) views.set(key, await call<StoreView>(`/experiments/${experimentId}/store?arm=${arm}`));
    return views.get(key)!;
  };

  // the server's verdicts: does this page (arm, or live version) answer this need? `${page}|${productId}|${need}`
  const verdicts = new Map<string, boolean>();
  const judgedBy = { llm: 0, keywords: 0 };
  const pageKey = (experimentId: string | null, arm: Arm | null, view: StoreView) => (experimentId && arm ? `${experimentId}:${arm}` : `live:${view.versionId}`);
  const judgeFor = (page: string): PageJudge => (product, need) => verdicts.get(`${page}|${product.id}|${need}`) ?? keywordJudge(product, need);
  const fetchVerdicts = async (experimentId: string | null, arm: Arm | null, page: string, checks: { productId: string; need: Need }[]) => {
    const todo = checks.filter((c, i) => !verdicts.has(`${page}|${c.productId}|${c.need}`) && checks.findIndex((d) => d.productId === c.productId && d.need === c.need) === i);
    if (!todo.length) return;
    const { answers } = await call<{ answers: { productId: string; need: Need; answered: boolean; by: 'llm' | 'keywords' }[] }>(
      '/experiments/page-answers', { experimentId, arm, checks: todo },
    );
    for (const a of answers) verdicts.set(`${page}|${a.productId}|${a.need}`, a.answered), judgedBy[a.by]++;
  };

  const tally = { shoppers: 0, events: 0, A: 0, B: 0, none: 0, asks: 0 };

  return {
    call, tally, judgedBy,
    get store() { return current!; },
    async loadStore() { current = await call<StoreView>('/store'); return current; },

    /** The shoppers for one seed: ids carry the seed, so another seed is a new group of people. */
    shoppers(seed: number, n: number, opts: ShopperOptions = {}): Buyer[] {
      const types = opts.mix && Object.fromEntries(Object.entries(BUYER_TYPES).map(([k, t]) => [k, { ...t, share: opts.mix![k] ?? 0 }]));
      const base = makeBuyers(current!, n, seed, { product: opts.product, types }).map((b) => ({ ...b, id: `s${seed}-${b.id}` }));
      tally.shoppers += base.length;
      return opts.twins ? withTwins(base) : base;
    },

    /** Send people through the shop in batches: assign arms, judge pages, shop, post events. */
    async send(people: Buyer[], seed: number): Promise<void> {
      for (let i = 0; i < people.length; i += batch) {
        const chunk = people.slice(i, i + batch);
        if (i > 0) current = await call<StoreView>('/store');
        const { assignments } = await call<{ assignments: { buyerId: string; experimentId: string | null; arm: Arm | null }[] }>(
          '/experiments/assign',
          { buyers: chunk.map((b) => ({ buyerId: b.id, pairId: b.pairId, productId: b.landing })) },
        );
        // ask the server once per (page, product, need) this batch needs, then shop
        const byPage = new Map<string, { experimentId: string | null; arm: Arm | null; checks: { productId: string; need: Need }[] }>();
        for (const [j, b] of chunk.entries()) {
          const { experimentId, arm } = assignments[j];
          if (!b.need) continue;
          const page = pageKey(experimentId, arm, await viewFor(experimentId, arm));
          if (!byPage.has(page)) byPage.set(page, { experimentId, arm, checks: [] });
          byPage.get(page)!.checks.push({ productId: b.landing, need: b.need });
        }
        for (const [page, { experimentId, arm, checks }] of byPage) await fetchVerdicts(experimentId, arm, page, checks);

        const events = [];
        for (const [j, b] of chunk.entries()) {
          const { experimentId, arm } = assignments[j];
          tally[arm ?? 'none']++;
          const view = await viewFor(experimentId, arm);
          events.push(...runBuyer(b, view, { seed, experimentId, arm, judge: judgeFor(pageKey(experimentId, arm, view)) }));
        }
        tally.asks += events.filter((e) => e.type === 'ask').length;
        const res = await call<{ accepted: number; rejected: unknown[] }>('/tracking/events', { events });
        tally.events += res.accepted;
        if (res.rejected.length) console.warn('rejected:', res.rejected);
      }
    },
  };
}

/** One line per experiment: status, buyers per arm, the decisive metric and the decision. */
export function summarize(e: Experiment): string {
  const r = e.result;
  const t = r?.primary ? r.tests?.[r.primary] : undefined; // the metric the test is decided on
  const line = t
    ? ` · ${t.metric} A ${(t.a * 100).toFixed(1)}% vs B ${(t.b * 100).toFixed(1)}% · p ${t.pValue?.toPrecision(2) ?? 'n/a'}`
    : r ? ` · CVR A ${(r.a.cvr * 100).toFixed(1)}% vs B ${(r.b.cvr * 100).toFixed(1)}% · P(B better) ${r.pBetter.toFixed(3)}` : '';
  const decision = e.decision ? `\n  → ${e.decision.outcome}: ${e.decision.reasons.join('; ')}` : '';
  return `${e.id} ${e.status} · buyers A ${e.buyersPerArm?.A ?? 0} / B ${e.buyersPerArm?.B ?? 0} of ${e.threshold}${line}${decision}`;
}
