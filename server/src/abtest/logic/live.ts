/**
 * Pure rules for a live A/B test. Owner: Jing Min.
 */
import type { Arm, Patch, PatchType, ShopEvent, StoreView, TestKind } from '../../contracts/index.js';

/** Patches that change what a shopper can buy (bundles, options inside a bundle) rather than what the page says. */
const CONVERSION_PATCHES: PatchType[] = ['add_bundle', 'update_bundle_components', 'add_option_group'];

/**
 * What a proposal is meant to improve, which picks the metric it is judged on:
 * a bundle or option change → conversion (more shoppers buy); a content fix → clarity (fewer shoppers need to ask).
 */
export function testKindOf(patches: Patch[]): TestKind {
  return patches.some((p) => CONVERSION_PATCHES.includes(p.type)) ? 'conversion' : 'clarity';
}

/** How many times a test may be evaluated: at the threshold, and at twice the threshold after a first "hold". */
export const MAX_LOOKS = 2;

/** Product ids a proposal changes. A store- or category-level patch reaches every page: '*'. */
export function targetsOf(patches: Patch[]): string[] {
  const ids = new Set<string>();
  for (const p of patches) ids.add(p.target.startsWith('product:') ? p.target.slice('product:'.length) : '*');
  return [...ids];
}

export const overlaps = (a: string[], b: string[]) => a.includes('*') || b.includes('*') || a.some((x) => b.includes(x));

/**
 * The pages whose shoppers a test on `targets` takes: the targets, plus the items inside a target bundle (the item's
 * page offers the set, "complete the set", and shoppers land on items, never on bundles). `armB` is the test's arm-B
 * store, where a new bundle exists. Two tests whose audiences overlap compete for the same shoppers.
 */
export function audienceOf(targets: string[], armB?: StoreView): string[] {
  const out = new Set(targets);
  for (const p of armB?.products ?? []) if (targets.includes(p.id)) for (const s of p.components?.slots ?? []) out.add(s.product_id);
  return [...out];
}

/** Does a shopper landing on `productId` take part in an experiment on `targets`? (Others see the live store.) */
export const inExperiment = (targets: string[], productId: string | null | undefined, armB?: StoreView) => {
  const audience = audienceOf(targets, armB);
  return audience.includes('*') || (productId != null && audience.includes(productId));
};

/** Stable 50/50 split: the same buyer always lands in the same arm of the same experiment. */
export function hashArm(experimentId: string, buyerId: string): Arm {
  let h = 2166136261;
  for (const ch of `${experimentId}:${buyerId}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h % 2 === 0 ? 'A' : 'B';
}

export const otherArm = (arm: Arm): Arm => (arm === 'A' ? 'B' : 'A');

/** A buyer counts once their visit has ended: they bought, or they left. */
export function finishedBuyers(events: ShopEvent[]): { A: Set<string>; B: Set<string> } {
  const out = { A: new Set<string>(), B: new Set<string>() };
  for (const e of events) {
    if (!e.arm || (e.type !== 'buy' && e.type !== 'leave')) continue;
    out[e.arm].add(e.buyerId ?? e.sessionId);
  }
  return out;
}

/** Evaluate once at the threshold, and once more at twice the threshold if the first answer was "hold". */
export function dueForEvaluation(perArm: { A: number; B: number }, threshold: number, evaluations: number): boolean {
  if (evaluations >= MAX_LOOKS) return false;
  return Math.min(perArm.A, perArm.B) >= threshold * (evaluations + 1);
}
