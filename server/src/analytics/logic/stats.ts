/**
 * Significance tests for A/B metrics. Pure functions, no dependencies. Owner: Wei Jin.
 *
 *   proportions (CVR, question rate): exact McNemar on twin pairs when there are enough of them,
 *                                     otherwise a pooled two-proportion z-test
 *   means (revenue per shopper):      Welch z-test (normal approximation, fine from ~30 shoppers per arm)
 * Every p-value is two-sided. `pBetter` is the Bayesian P(B better), reported next to it.
 */
import type { MetricName, MetricTest } from '../../contracts/index.js';

/** Fewer twin pairs than this → treat the arms as independent groups. */
export const MIN_PAIRS = 10;

/** Standard normal CDF (Abramowitz–Stegun 7.1.26). */
export function phi(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** P(X > 0.5) for X ~ Beta(a, b) with whole-number a, b: P(X ≤ 0.5) = P(Binomial(a + b − 1, 0.5) ≥ a). */
export function betaAboveHalf(a: number, b: number): number {
  const n = a + b - 1;
  let logC = 0; // log C(n, 0)
  let atMost = 0; // P(Binomial ≤ a − 1)
  for (let k = 0; k <= a - 1; k++) {
    if (k > 0) logC += Math.log(n - k + 1) - Math.log(k);
    atMost += Math.exp(logC + n * Math.log(0.5));
  }
  return clamp01(atMost);
}

/** Exact two-sided McNemar test: of the pairs where the twins differ, is the split further from 50/50 than chance? */
export function mcnemarExact(bOnly: number, aOnly: number): number {
  const n = bOnly + aOnly;
  if (n === 0) return 1;
  const k = Math.min(bOnly, aOnly);
  let logC = 0;
  let tail = 0; // P(Binomial(n, 0.5) ≤ k)
  for (let i = 0; i <= k; i++) {
    if (i > 0) logC += Math.log(n - i + 1) - Math.log(i);
    tail += Math.exp(logC + n * Math.log(0.5));
  }
  return Math.min(1, 2 * tail);
}

export interface Count { x: number; n: number } // x shoppers out of n did the thing (bought, asked…)
export interface PairCounts { pairs: number; bOnly: number; aOnly: number } // only the B twin / only the A twin did it

/**
 * A proportion metric, A vs B. `better: 'lower'` for things we want fewer of (shoppers asking).
 * With at least MIN_PAIRS twin pairs the p-value and pBetter come from the pairs (only the pairs whose twins differ
 * carry information); `diff` and `se` always describe the arms as independent groups, for guardrail margins.
 */
export function proportionTest(metric: MetricName, better: 'higher' | 'lower', a: Count, b: Count, paired?: PairCounts | null): MetricTest {
  const ra = a.n ? a.x / a.n : 0;
  const rb = b.n ? b.x / b.n : 0;
  // Beta(1 + x, 1 + n − x) posterior per arm, normal approximation (never zero spread, even at 0 / n)
  const post = ({ x, n }: Count) => {
    const s = x + 1;
    const f = n - x + 1;
    return { mean: s / (s + f), variance: (s * f) / ((s + f) ** 2 * (s + f + 1)) };
  };
  const pa = post(a);
  const pb = post(b);
  const se = Math.sqrt(pa.variance + pb.variance);
  const pHigher = phi((pb.mean - pa.mean) / se);

  const sign = better === 'higher' ? 1 : -1;
  const base = { metric, better, a: ra, b: rb, diff: rb - ra, se };
  if (paired && paired.pairs >= MIN_PAIRS) {
    const [bWins, aWins] = better === 'higher' ? [paired.bOnly, paired.aOnly] : [paired.aOnly, paired.bOnly];
    return {
      ...base, method: 'mcnemar_exact', n: { A: paired.pairs, B: paired.pairs },
      pValue: mcnemarExact(paired.bOnly, paired.aOnly), pBetter: betaAboveHalf(1 + bWins, 1 + aWins), discordant: { bWins, aWins },
    };
  }
  const pooled = (a.x + b.x) / (a.n + b.n || 1);
  const seH0 = Math.sqrt(pooled * (1 - pooled) * (1 / (a.n || 1) + 1 / (b.n || 1)));
  return {
    ...base, method: 'two_proportion_z', n: { A: a.n, B: b.n },
    pValue: seH0 ? 2 * (1 - phi(Math.abs(rb - ra) / seH0)) : null,
    pBetter: sign > 0 ? pHigher : 1 - pHigher,
  };
}

/** A mean over shoppers (revenue per shopper, 0 for those who didn't buy), A vs B: Welch z-test. */
export function meanTest(metric: MetricName, better: 'higher' | 'lower', a: number[], b: number[]): MetricTest {
  const stats = (xs: number[]) => {
    const n = xs.length;
    const mean = n ? xs.reduce((s, x) => s + x, 0) / n : 0;
    const variance = n > 1 ? xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) : 0;
    return { n, mean, variance };
  };
  const sa = stats(a);
  const sb = stats(b);
  const diff = sb.mean - sa.mean;
  const se = Math.sqrt((sa.n ? sa.variance / sa.n : 0) + (sb.n ? sb.variance / sb.n : 0));
  const signed = better === 'higher' ? diff : -diff;
  return {
    metric, better, a: sa.mean, b: sb.mean, diff, se, method: 'welch_z', n: { A: sa.n, B: sb.n },
    pValue: se ? 2 * (1 - phi(Math.abs(diff) / se)) : diff === 0 ? null : 0,
    pBetter: se ? phi(signed / se) : signed > 0 ? 1 : signed < 0 ? 0 : 0.5,
  };
}

/**
 * P(B is worse than A by more than `margin`) on a metric, normal approximation.
 * `relative`: the margin is a share of A's value (0.02 = 2% of A).
 */
export function pWorseBy(t: MetricTest, margin: number, relative: boolean): number {
  const worseBy = t.better === 'higher' ? -t.diff : t.diff; // > 0 when B is worse
  const m = relative ? margin * Math.abs(t.a) : margin;
  if (!t.se) return worseBy > m ? 1 : 0;
  return clamp01(phi((worseBy - m) / t.se));
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
