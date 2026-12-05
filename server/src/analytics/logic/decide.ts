/**
 * Promote / demote / hold from a comparison and the seller's decision rule (rules.json → decision). Owner: Wei Jin.
 *
 * Each test is decided on its primary metric (see compareArms):
 *   clarity test    → fewer shoppers asking about the product (question_rate, lower is better)
 *   conversion test → more shoppers buying (cvr, higher is better)
 *
 * Every outcome needs a significant p-value, in either direction:
 *   promote  B is better on the primary metric with p < alpha for this look, and no guardrail is breached
 *   demote   a guardrail is breached (B worse than A by more than its margin, one-sided p < alpha),
 *            or B is worse on the primary metric with p < alpha
 *   hold     otherwise (at the last look a hold closes the test as "held": the live page stays)
 *
 * alpha (default 0.05, i.e. 95% confidence) is split evenly across the looks (Bonferroni): a test that may be
 * evaluated twice uses 0.025 at each look, so looking twice doesn't raise the chance of a false win (or a false
 * loss) above 5%. Before 4 Dec demotion used the Bayesian P(B worse) ≥ reject.p_worse_min (0.8): about a 20%
 * one-sided test, so a change with no effect was demoted about half the time on independent traffic.
 */
import type {
  Comparison, Decision, DecideOptions, DecisionRule, GuardrailCheck, MetricName, MetricTest, TestKind,
} from '../../contracts/index.js';
import { pWorseBy } from './stats.js';

/**
 * Metrics that must not get worse, per kind of test (margins from rules.json → decision.guardrails):
 *   a clarity fix must not cost sales (people leaving silently instead of asking also lowers the question rate);
 *   a bundle must not just give away margin (more orders, less money per shopper) or confuse shoppers.
 */
export const GUARDRAILS: Record<TestKind, { metric: MetricName; margin: number; relative: boolean }[]> = {
  clarity: [
    { metric: 'cvr', margin: 0.02, relative: false },
    { metric: 'revenue_per_session', margin: 0.02, relative: true },
  ],
  conversion: [
    { metric: 'revenue_per_session', margin: 0.02, relative: true },
    { metric: 'question_rate', margin: 0.02, relative: false },
  ],
};

const LABEL: Record<MetricName, string> = {
  cvr: 'conversion',
  question_rate: 'shoppers asking about the product',
  revenue_per_session: 'revenue per shopper',
};

export function decide(c: Comparison, rule: DecisionRule | undefined, opts: DecideOptions = {}): Decision {
  const promoteAt = rule?.promote?.p_better_min ?? 0.95;
  const primary = c.primary && c.tests?.[c.primary];
  // older comparisons without per-metric tests (rules.json → reject.p_worse_min is used only here now)
  if (!primary) return decideOnPBetter(c, promoteAt, rule?.reject?.p_worse_min ?? 0.8);

  const alpha = (rule?.alpha ?? 0.05) / Math.max(1, opts.looks ?? 1);
  // a guardrail is breached when B is significantly worse than A by more than its margin:
  // one-sided p = P(a gap this large | B is exactly `margin` worse) = 1 − pWorse
  const guardrails: GuardrailCheck[] = GUARDRAILS[c.kind ?? 'conversion'].flatMap((g) => {
    const t = c.tests?.[g.metric];
    if (!t) return [];
    const pWorse = pWorseBy(t, g.margin, g.relative);
    return [{ ...g, pWorse, breached: 1 - pWorse < alpha }];
  });
  const base = { alpha, guardrails };
  const breached = guardrails.filter((g) => g.breached);
  if (breached.length) {
    return {
      ...base, outcome: 'demote',
      reasons: breached.map((g) => `Guardrail: ${LABEL[g.metric]} ${describe(c.tests![g.metric]!)}, worse by more than ${margin(g)}: p = ${fmtP(1 - g.pWorse)} < ${alpha} (one-sided)`),
    };
  }

  const head = `${cap(LABEL[primary.metric])} ${describe(primary)}`;
  const significant = primary.pValue !== null && primary.pValue < alpha;
  if (significant && primary.pBetter > 0.5) {
    return { ...base, outcome: 'promote', reasons: [`${head}: p = ${fmtP(primary.pValue)} < ${alpha} (${method(primary)}), P(B better) = ${primary.pBetter.toFixed(3)}`] };
  }
  if (significant && primary.pBetter < 0.5) {
    return { ...base, outcome: 'demote', reasons: [`${head}: B worse, p = ${fmtP(primary.pValue)} < ${alpha} (${method(primary)}), P(B better) = ${primary.pBetter.toFixed(3)}`] };
  }
  return {
    ...base, outcome: 'hold',
    reasons: [`${head}: p = ${fmtP(primary.pValue)}, needs < ${alpha} (${method(primary)}); not enough evidence either way`],
  };
}

/** The rule before per-kind tests: Bayesian P(B beats A on CVR) only. */
function decideOnPBetter(c: Comparison, promoteAt: number, rejectAt: number): Decision {
  const pWorse = 1 - c.pBetter;
  if (c.pBetter >= promoteAt) return { outcome: 'promote', reasons: [`P(B beats A on CVR) = ${c.pBetter.toFixed(3)} ≥ ${promoteAt}`] };
  if (pWorse >= rejectAt) return { outcome: 'demote', reasons: [`P(B worse than A) = ${pWorse.toFixed(3)} ≥ ${rejectAt}`] };
  return { outcome: 'hold', reasons: [`P(B beats A) = ${c.pBetter.toFixed(3)}: not enough evidence either way`] };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const value = (t: MetricTest, x: number) => (t.metric === 'revenue_per_session' ? `RM${x.toFixed(2)}` : pct(x));
const describe = (t: MetricTest) => `A ${value(t, t.a)} → B ${value(t, t.b)}`;
const margin = (g: GuardrailCheck) => (g.relative ? `${g.margin * 100}%` : `${g.margin * 100} points`);
const fmtP = (p: number | null) => (p === null ? 'n/a' : p < 0.001 ? p.toExponential(1) : p.toFixed(3));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const method = (t: MetricTest) =>
  t.method === 'mcnemar_exact'
    ? `McNemar exact on ${t.n.A} twin pairs: B better in ${t.discordant!.bWins}, A in ${t.discordant!.aWins}`
    : t.method === 'two_proportion_z'
      ? `two-proportion z-test, ${t.n.A} vs ${t.n.B} shoppers`
      : `Welch z-test, ${t.n.A} vs ${t.n.B} shoppers`;
