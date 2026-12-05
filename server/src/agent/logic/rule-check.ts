/**
 * Checks a proposal against the merchant's own rules, written in markdown. Owner: Brian.
 *
 * Runs after the rule-based validator passed (or asked for approval). It can only make the verdict stricter:
 *   a broken rule → fail, with the rule quoted · the model failed → needs_approval (a person checks it) ·
 *   no model or no rules → the verdict stays as it is.
 */
import type { Proposal, StoreView, Verdict } from '../../contracts/index.js';
import { askJson, type Llm } from './llm-json.js';

export const RULE_CHECK_SYSTEM = `You check a proposed change to an online shop against the merchant's rules. You are strict and literal.
Report a violation only when the change clearly breaks a written rule (e.g. puts an item in a bundle that a rule says may never be in one, promises something a rule forbids, uses words a rule bans). Style preferences that are only suggestions are not violations.
Prices: every price and surcharge in the change was computed by the shop's system from the catalog and the seller's price rules (an option inside a bundle costs the catalog price difference; a new bundle costs its items less the seller's allowed discount). They are not price changes: don't report them unless a rule forbids offering that option or item at all.
Answer JSON only: {"violations":[{"rule":"<the rule, quoted>","why":"<what in the change breaks it>"}]}. No violations → {"violations":[]}.`;

export function ruleCheckPrompt(proposal: Proposal, view: StoreView, merchantRules: string): string {
  const name = (id: string) => view.products.find((p) => p.id === id)?.name;
  const patches = proposal.patches.map((p) => {
    const target = p.target.startsWith('product:') ? p.target.slice(8) : p.target;
    return { type: p.type, target: name(target) ? `${target} "${name(target)}"` : target, change: p.payload };
  });
  return `Merchant's rules:\n${merchantRules.trim()}\n\nProposed change (hypothesis: ${proposal.hypothesis}):\n${JSON.stringify(patches, null, 1)}`;
}

export async function checkMerchantRules(llm: Llm, proposal: Proposal, view: StoreView, merchantRules: string, verdict: Verdict): Promise<Verdict> {
  if (verdict.status === 'fail' || !llm.enabled || !merchantRules.trim()) return verdict;
  try {
    const raw = await askJson<{ violations?: { rule?: unknown; why?: unknown }[] }>(llm, RULE_CHECK_SYSTEM, ruleCheckPrompt(proposal, view, merchantRules));
    const broken = (Array.isArray(raw.violations) ? raw.violations : [])
      .filter((v) => typeof v?.rule === 'string')
      .map((v) => `merchant rule "${String(v.rule).trim()}": ${typeof v.why === 'string' ? v.why : 'broken'}`);
    return broken.length ? { ...verdict, status: 'fail', violations: broken } : verdict;
  } catch {
    return { ...verdict, status: 'needs_approval', violations: [...verdict.violations, 'merchant rules could not be checked: a person must approve'] };
  }
}
