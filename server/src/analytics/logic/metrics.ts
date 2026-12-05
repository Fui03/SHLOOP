/**
 * Pure metrics over ShopEvents. Owner: Wei Jin.
 */
import type {
  Arm, ArmMetrics, CompareOptions, Comparison, MetricName, MetricTest, PairedResult, ShopEvent,
} from '../../contracts/index.js';
import { betaAboveHalf, MIN_PAIRS, meanTest, phi, proportionTest } from './stats.js';

export { betaAboveHalf, MIN_PAIRS } from './stats.js';

export function summarize(events: ShopEvent[], arm: Arm): ArmMetrics {
  const sessions = new Set(events.map((e) => e.sessionId));
  const count = (t: ShopEvent['type']) => events.filter((e) => e.type === t).length;
  const buyers = new Set(events.filter((e) => e.type === 'buy').map((e) => e.sessionId));
  const views = count('view');
  const clicks = count('click');
  const buys = count('buy');
  const revenue = events.filter((e) => e.type === 'buy').reduce((s, e) => s + e.value, 0);
  return {
    arm, sessions: sessions.size, views, clicks, addToCarts: count('add_to_cart'), buys,
    revenue: Math.round(revenue * 100) / 100,
    ctr: views ? clicks / views : 0,
    cvr: sessions.size ? buyers.size / sessions.size : 0,
    aov: buys ? revenue / buys : 0,
    questionsAsked: count('ask'),
    revenuePerSession: sessions.size ? revenue / sessions.size : 0,
  };
}

/**
 * Is this a question the change under test should make unnecessary?
 * Only questions about the products under test count. A clarity test (content fix) ignores bundle questions
 * (`reason: unclear:bundle_*`), which a better description can't answer. Live questions have no reason: they all count.
 */
export function isRelevantQuestion(e: ShopEvent, opts: CompareOptions = {}): boolean {
  if (e.type !== 'ask') return false;
  const targets = opts.targets ?? ['*'];
  if (!targets.includes('*') && !(e.productId != null && targets.includes(e.productId))) return false;
  if (opts.kind === 'clarity' && e.reason?.startsWith('unclear:bundle')) return false;
  return true;
}

/**
 * B vs A on every metric. The decision is made on `primary`:
 *   clarity test    → question_rate (shoppers who asked a relevant question ÷ shoppers; lower is better)
 *   conversion test → cvr (shoppers who bought ÷ shoppers; higher is better)
 * The other metrics are guardrails (see decide.ts). lift / pBetter / pValue stay about CVR, as before.
 */
export function compareArms(control: ShopEvent[], treatment: ShopEvent[], opts: CompareOptions = {}): Comparison {
  const a = summarize(control, 'A');
  const b = summarize(treatment, 'B');
  const kind = opts.kind ?? 'conversion';

  const bought = (e: ShopEvent) => e.type === 'buy';
  const asked = (e: ShopEvent) => isRelevantQuestion(e, { ...opts, kind });
  const shoppers = (events: ShopEvent[], did: (e: ShopEvent) => boolean) => ({
    x: new Set(events.filter(did).map((e) => e.sessionId)).size,
    n: new Set(events.map((e) => e.sessionId)).size,
  });
  const revenuePerShopper = (events: ShopEvent[]) => {
    const by = new Map<string, number>();
    for (const e of events) by.set(e.sessionId, (by.get(e.sessionId) ?? 0) + (e.type === 'buy' ? e.value : 0));
    return [...by.values()];
  };

  const paired = pairedConversion(control, treatment);
  const tests: Partial<Record<MetricName, MetricTest>> = {
    cvr: proportionTest('cvr', 'higher', shoppers(control, bought), shoppers(treatment, bought), paired),
    question_rate: proportionTest('question_rate', 'lower', shoppers(control, asked), shoppers(treatment, asked), pairedBy(control, treatment, asked)),
    revenue_per_session: meanTest('revenue_per_session', 'higher', revenuePerShopper(control), revenuePerShopper(treatment)),
  };

  // CVR, independent arms (kept for the dashboard and older readers)
  const post = (m: ArmMetrics) => {
    const s = Math.round(m.cvr * m.sessions) + 1;
    const f = m.sessions - (s - 1) + 1;
    const mean = s / (s + f);
    return { mean, variance: (s * f) / ((s + f) ** 2 * (s + f + 1)) };
  };
  const pa = post(a);
  const pb = post(b);
  const pBetter = phi((pb.mean - pa.mean) / Math.sqrt(pa.variance + pb.variance || 1));
  const pooled = (a.cvr * a.sessions + b.cvr * b.sessions) / (a.sessions + b.sessions || 1);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / (a.sessions || 1) + 1 / (b.sessions || 1)));
  const pValue = se ? 2 * (1 - phi(Math.abs(b.cvr - a.cvr) / se)) : null;

  return {
    a, b, metric: 'cvr', lift: a.cvr ? (b.cvr - a.cvr) / a.cvr : 0,
    // decide on the twins when there are enough pairs; otherwise on the independent arms
    pBetter: paired && paired.pairs >= MIN_PAIRS ? paired.pBetter : pBetter,
    pValue, pBetterUnpaired: pBetter, paired,
    kind, primary: kind === 'clarity' ? 'question_rate' : 'cvr', tests,
  };
}

/**
 * Twins (events with the same pairId, one buyer in each arm): did each twin buy?
 * Only the pairs where exactly one twin bought say anything about A vs B.
 * pBetter = P(θ > 0.5) for θ ~ Beta(1 + bOnly, 1 + aOnly), where θ is the share of split pairs that B wins.
 */
export function pairedConversion(control: ShopEvent[], treatment: ShopEvent[]): PairedResult | null {
  const r = pairedBy(control, treatment, (e) => e.type === 'buy');
  return r && { ...r, pBetter: betaAboveHalf(1 + r.bOnly, 1 + r.aOnly) };
}

/** Twins seen in both arms: in how many pairs did only the B twin, only the A twin, both or neither do `did`? */
export function pairedBy(control: ShopEvent[], treatment: ShopEvent[], did: (e: ShopEvent) => boolean): Omit<PairedResult, 'pBetter'> | null {
  const flag = (events: ShopEvent[]) => {
    const m = new Map<string, boolean>();
    for (const e of events) if (e.pairId) m.set(e.pairId, (m.get(e.pairId) ?? false) || did(e));
    return m;
  };
  const a = flag(control);
  const b = flag(treatment);
  const ids = [...a.keys()].filter((id) => b.has(id));
  if (!ids.length) return null;
  const r = { pairs: ids.length, bOnly: 0, aOnly: 0, both: 0, neither: 0 };
  for (const id of ids) {
    const [x, y] = [a.get(id), b.get(id)];
    if (x && y) r.both++;
    else if (y) r.bOnly++;
    else if (x) r.aOnly++;
    else r.neither++;
  }
  return r;
}
