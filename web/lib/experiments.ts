/**
 * A/B tests as the merchant reads them: two versions of one bundle (or product), how many shoppers bought each,
 * and how much each earned. Pure functions; the page stays thin.
 */
import type { Arm, ArmMetrics, BundleComponents, Experiment, Product, ShopEvent } from '@contracts/index.js';
import { describePatch, proposalProductId } from './insights';
import { priceIndex, saleValue, toSen } from './metrics';

export interface VersionLine { text: string; changed: boolean }
export interface Versions { productId: string | null; a: VersionLine[]; b: VersionLine[] }

const slotText = (s: BundleComponents['slots'][number], nameOf: (id: string) => string) =>
  [nameOf(s.product_id), s.grade, s.style, s.colour].filter(Boolean).join(' · ');

/**
 * What shoppers saw in each arm. A bundle-contents change lists both bundles item by item and marks the items that
 * differ; any other change shows the live page against the change in words.
 */
export function versionsOf(experiment: Experiment, products: Product[]): Versions {
  const productId = proposalProductId(experiment.proposal.patches);
  const product = products.find((p) => p.id === productId);
  const nameOf = (id: string) => products.find((p) => p.id === id)?.name ?? id;
  const contents = experiment.proposal.patches.find((p) => p.type === 'update_bundle_components');

  if (contents && product?.components) {
    const a = product.components.slots.map((s) => slotText(s, nameOf));
    const b = (contents.payload as BundleComponents).slots.map((s) => slotText(s, nameOf));
    return {
      productId,
      a: a.map((text, i) => ({ text, changed: text !== b[i] })),
      b: b.map((text, i) => ({ text, changed: text !== a[i] })),
    };
  }
  return {
    productId,
    a: [{ text: 'The page as it is live today', changed: false }],
    b: experiment.proposal.patches.map((p) => ({ text: describePatch(p, products), changed: true })),
  };
}

/** Per-arm metrics from raw experiment events (used while a test is still running and has no result yet). */
export function armMetrics(events: ShopEvent[], arm: Arm, products: Product[]): ArmMetrics {
  const prices = priceIndex(products);
  const mine = events.filter((e) => e.arm === arm);
  const sessions = new Set(mine.map((e) => e.sessionId));
  const buyers = new Set(mine.filter((e) => e.type === 'buy').map((e) => e.sessionId));
  const count = (t: ShopEvent['type']) => mine.filter((e) => e.type === t).length;
  const views = count('view');
  const buys = count('buy');
  const revenue = toSen(mine.reduce((s, e) => s + saleValue(e, prices), 0));
  return {
    arm, sessions: sessions.size, views, clicks: count('click'), addToCarts: count('add_to_cart'), buys, revenue,
    ctr: views ? count('click') / views : 0,
    cvr: sessions.size ? buyers.size / sessions.size : 0,
    aov: buys ? toSen(revenue / buys) : 0,
    questionsAsked: 0,
  };
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26), enough for a display-only estimate. */
function phi(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/**
 * Rough chance that B converts better than A, from a normal approximation. Only for running tests, which have no
 * server result yet; finished tests show the server's own P(B > A).
 */
export function chanceBBetter(a: ArmMetrics, b: ArmMetrics): number | null {
  if (!a.sessions || !b.sessions) return null;
  const se = Math.sqrt((a.cvr * (1 - a.cvr)) / a.sessions + (b.cvr * (1 - b.cvr)) / b.sessions);
  if (se === 0) return null;
  return phi((b.cvr - a.cvr) / se);
}

export interface Scorecard {
  a: ArmMetrics;
  b: ArmMetrics;
  /** (B − A) ÷ A on conversion; null when A sold nothing. */
  lift: number | null;
  pBetter: number | null;
  /** Which version is ahead on buyers (ties: null). */
  leader: Arm | null;
  interim: boolean;
}

export function scorecard(experiment: Experiment, events: ShopEvent[] | null, products: Product[]): Scorecard | null {
  const r = experiment.result;
  if (r) {
    // a live test can have a result from a first "hold" while it keeps collecting shoppers
    return { a: r.a, b: r.b, lift: r.lift, pBetter: r.pBetter, interim: !experiment.decision, leader: lead(r.a, r.b) };
  }
  if (!events?.length) return null;
  const a = armMetrics(events, 'A', products);
  const b = armMetrics(events, 'B', products);
  return { a, b, lift: a.cvr ? (b.cvr - a.cvr) / a.cvr : null, pBetter: chanceBBetter(a, b), interim: true, leader: lead(a, b) };
}

function lead(a: ArmMetrics, b: ArmMetrics): Arm | null {
  if (a.cvr === b.cvr) return null;
  return b.cvr > a.cvr ? 'B' : 'A';
}

/** The product ids with a test running now, and the test's id. */
export function runningTests(experiments: Experiment[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of experiments) {
    const id = proposalProductId(e.proposal.patches);
    if (e.status === 'running' && id) m.set(id, e.id);
  }
  return m;
}

/** A short "what changed" for lists: "Thermal Crew Socks (1 pair): grey → white". */
export function changeSummary(v: Pick<Versions, 'a' | 'b'>): string {
  const out: string[] = [];
  v.b.forEach((line, i) => {
    if (!line.changed) return;
    const before = v.a[i];
    if (!before || before.text === 'The page as it is live today') return void out.push(line.text);
    const [nameA, ...restA] = before.text.split(' · ');
    const [nameB, ...restB] = line.text.split(' · ');
    if (nameA !== nameB) return void out.push(`${before.text} → ${line.text}`);
    // Same item, different attributes: keep only the ones that differ ("warm · grey" → "warm · navy" is "grey → navy").
    const diff = restA.map((x, j) => [x, restB[j]]).filter(([x, y]) => x !== y);
    const from = diff.map(([x]) => x).filter(Boolean).join(' · ');
    const to = diff.map(([, y]) => y).filter(Boolean).join(' · ');
    out.push(`${nameA}: ${from || '—'} → ${to || '—'}`);
  });
  return out.join('; ');
}
