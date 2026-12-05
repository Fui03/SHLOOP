/**
 * A/B experiments, shopper events and metrics. Owner: Wei Jin.
 */
import type { Proposal } from './enquiry.js';

export type Arm = 'A' | 'B'; // A = control (live store), B = live store + proposal patches
export const SHOP_EVENT_TYPES = ['view', 'click', 'add_to_cart', 'buy', 'ask', 'leave'] as const;
export type ShopEventType = (typeof SHOP_EVENT_TYPES)[number];

export interface ShopEvent {
  id: string;
  sessionId: string;
  personaId: string;
  experimentId: string | null; // null for live/historical traffic
  arm: Arm | null;
  type: ShopEventType;
  productId: string | null;
  value: number; // RM; > 0 only for buy
  at: string;
  // added for the buyer simulator (all optional, so older producers still type-check)
  buyerId?: string;
  pairId?: string; // simulated twins: two buyers with the same preferences, one per arm
  buyerType?: string; // window_shopper | simple_buyer | budget_buyer | bundle_customiser | unsure_buyer …
  reason?: string; // ask: what was unclear · leave: why they left (just_browsing, over_budget, unclear:<need>, cart_abandoned …)
  text?: string; // ask: the question the buyer typed
  source?: 'simulator' | 'live';
}

/** What a producer sends to POST /api/tracking/events: the server fills in a missing id and at. */
export type ShopEventInput = Omit<ShopEvent, 'id' | 'at'> & { id?: string; at?: string };

export interface ShopEventFilter {
  experimentId?: string;
  arm?: Arm;
  type?: ShopEventType;
  buyerId?: string;
  limit?: number;
}

/** queued → running (live, waiting for buyers) → evaluating → promoted | demoted | held */
export type ExperimentStatus = 'queued' | 'running' | 'evaluating' | 'promoted' | 'demoted' | 'held';

export interface Experiment {
  id: string;
  proposal: Proposal;
  controlVersionId: string;
  status: ExperimentStatus;
  sessionsPerArm: number;
  seed: number;
  startedAt: string;
  finishedAt: string | null;
  result: Comparison | null;
  decision: Decision | null;
  // live A/B (added 4 Dec)
  targets?: string[]; // product ids the patches change; '*' = the whole store
  threshold?: number; // finished buyers needed in EACH arm before evaluating
  buyersPerArm?: { A: number; B: number }; // finished buyers so far
  evaluations?: number; // 1 at the threshold, 2 at twice the threshold (after a first "hold")
  kind?: TestKind; // what the change is meant to improve, from its patches (added 4 Dec)
}

/**
 * What a test tries to improve, which picks its primary metric (added 4 Dec):
 *   clarity    → content fixes (name, description, FAQ, info block): fewer shoppers asking about the product
 *   conversion → bundles and options (add_bundle, update_bundle_components, add_option_group): more shoppers buying
 */
export type TestKind = 'clarity' | 'conversion';

export type MetricName = 'cvr' | 'question_rate' | 'revenue_per_session';

/** One metric, A vs B, with its significance test. */
export interface MetricTest {
  metric: MetricName;
  better: 'higher' | 'lower';
  a: number; // the metric in arm A
  b: number; // the metric in arm B
  diff: number; // b − a
  se: number; // standard error of diff (normal approximation), for guardrail margins
  pValue: number | null; // two-sided; null when both arms are identical with no spread (e.g. nobody asked)
  pBetter: number; // P(B better than A on this metric)
  method: 'mcnemar_exact' | 'two_proportion_z' | 'welch_z';
  n: { A: number; B: number }; // shoppers per arm (or pairs for mcnemar_exact)
  discordant?: { bWins: number; aWins: number }; // twins only: pairs where only one twin did better
}

export interface CompareOptions {
  kind?: TestKind;
  targets?: string[]; // product ids under test ('*' = whole store): only questions about these count
}

export interface DecideOptions {
  look?: number; // 1 at the threshold, 2 at twice the threshold
  looks?: number; // how many looks the test may take (alpha is split across them)
}

/** A metric that must not get worse while the primary one improves. */
export interface GuardrailCheck {
  metric: MetricName;
  margin: number; // how much worse is tolerated (absolute, or relative to A when `relative`)
  relative: boolean;
  pWorse: number; // P(B worse than A by more than the margin)
  breached: boolean;
}

export interface ArmMetrics {
  arm: Arm;
  sessions: number;
  views: number;
  clicks: number;
  addToCarts: number;
  buys: number;
  revenue: number;
  ctr: number; // clicks / views
  cvr: number; // sessions with a buy / sessions
  aov: number; // revenue / buys
  questionsAsked: number; // ask events in the arm
  revenuePerSession?: number; // revenue / sessions (0 for shoppers who didn't buy)
}

export interface Comparison {
  a: ArmMetrics;
  b: ArmMetrics;
  metric: 'cvr';
  lift: number; // (b - a) / a
  pBetter: number; // P(B > A), Bayesian; from the twin pairs when there are enough of them
  pValue: number | null; // two-proportion z-test, shown for reference
  pBetterUnpaired?: number; // P(B > A) treating the arms as independent groups (what a real store would see)
  paired?: PairedResult | null;
  // per-kind evaluation (added 4 Dec). lift / pBetter / pValue above stay about CVR for the dashboard.
  kind?: TestKind;
  primary?: MetricName; // the metric the decision is made on
  tests?: Partial<Record<MetricName, MetricTest>>;
}

/** Twins: the same simulated buyer profile once in each arm. Only the pairs whose outcomes differ carry information. */
export interface PairedResult {
  pairs: number;
  bOnly: number; // only the arm-B twin bought
  aOnly: number; // only the arm-A twin bought
  both: number;
  neither: number;
  pBetter: number; // P(B > A) from Beta(1 + bOnly, 1 + aOnly)
}

export type DecisionOutcome = 'promote' | 'demote' | 'hold';
export interface Decision {
  outcome: DecisionOutcome;
  reasons: string[];
  alpha?: number; // significance level used at this look (added 4 Dec)
  guardrails?: GuardrailCheck[];
}
