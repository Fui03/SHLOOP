/**
 * Trigger + the conversations behind it + the store + the merchant's rules → root cause and the kind of fix.
 * Owner: Brian.
 *
 * Each topic has a usual fix (DEFAULT_ACTION). The model reads the whole conversations, the product's page and the
 * merchant's rules, and may pick another fix when a rule forbids the usual one: "W08 is never in a bundle" turns a
 * request to swap W08 into a set into a clearer description instead. It never writes the patch itself (propose.ts).
 * Without a model: the usual fix for content topics, no change for the others.
 */
import type { Diagnosis, StoreView, Trigger } from '../../contracts/index.js';
import { type Conversation, productSheet, renderConversation } from './conversation.js';
import { askJson, type Llm } from './llm-json.js';
import type { AgentTopic } from './tagger.js';

/** An earlier fix for the same product and topic, and how it ended: its A/B decision, or rejected by the validator. */
export interface Attempt {
  proposalId: string;
  experimentId: string | null;
  outcome: 'promote' | 'demote' | 'hold' | 'rejected';
  patchTypes: string[];
  violations?: string[];
}

export const FIX_ACTIONS = ['rename', 'rewrite_description', 'add_swap_option', 'new_bundle', 'no_change'] as const;
export type FixAction = (typeof FIX_ACTIONS)[number];

/** The usual fix for each topic. */
export const DEFAULT_ACTION: Record<AgentTopic, FixAction> = {
  product_name_misleading: 'rename',
  product_description_misleading: 'rewrite_description',
  bundle_swap: 'add_swap_option',
  bundle_offer: 'new_bundle',
  none: 'no_change',
};

/** What the agent decided to do: the diagnosis (for the dashboard) and the fix to write. */
export interface Plan {
  diagnosis: Diagnosis;
  action: FixAction;
  /** The product the fix changes (for new_bundle: the item the shoppers asked on). */
  productId: string | null;
  /** Items the fix involves beyond the target (new_bundle: what goes in it; add_swap_option: what can be swapped in). */
  productIds: string[];
  why: string;
  by: 'llm' | 'rules';
}

const describeAttempt = (a: Attempt) =>
  a.outcome === 'rejected'
    ? `earlier fix ${a.proposalId} (${a.patchTypes.join(', ')}) → rejected by the validator: ${(a.violations ?? []).join('; ')}`
    : `earlier fix ${a.proposalId} (${a.patchTypes.join(', ')}) → ${a.outcome} in ${a.experimentId}: buyers still ask, try something else`;

export const DIAGNOSE_SYSTEM = `You are the store improvement agent for a small online shop. Several customers asked about the same product and topic.
Read their whole conversations, the product page, and the merchant's rules, then decide the root cause and ONE fix.
Fixes (use exactly these ids):
- rename: change the product's name so it stops misleading (only for product_name_misleading, unless a rule says otherwise).
- rewrite_description: rewrite the product's description so it answers what customers keep asking, from catalog facts only.
- add_swap_option: on a BUNDLE, let customers swap an item inside it for another catalog item, or choose the colour / warmth grade / style of an item inside it, priced from the catalog and the seller's rules.
- new_bundle: create a new bundle of catalog ITEMS that customers asked to buy together.
- no_change: nothing on the page can fix it, or every fix would break a merchant rule.
Rules:
- The merchant's rules come first. If the usual fix for the topic would break one (e.g. an item may never be in a bundle), choose another fix that respects it (often rewrite_description, explaining the choice on the page) or no_change.
- If earlier fixes for this problem were held, demoted or rejected, don't repeat them: pick a different approach and say why.
- Never invent prices, discounts, materials, warmth, delivery promises or claims. Use catalog facts.
- productId: the product the fix changes (for new_bundle, the item customers asked about). productIds: other catalog items involved (new_bundle: every item in it; add_swap_option: the items customers want to swap IN).
- Answer JSON only: {"rootCause":"one sentence","evidence":[{"messageId":"…","quote":"…"}],"reasoning":["step","step"],"action":"<fix id>","productId":"…","productIds":["…"],"why":"one sentence"}.`;

export function diagnosePrompt(trigger: Trigger, view: StoreView, convos: Conversation[], attempts: Attempt[], merchantRules: string): string {
  const product = view.products.find((p) => p.id === trigger.productId);
  const inside = product?.components ? [...new Set(product.components.slots.map((s) => s.product_id))] : [];
  const related = inside.map((id) => view.products.find((p) => p.id === id)).filter((p) => p !== undefined);
  return [
    `Problem: ${trigger.count} distinct customers, topic ${trigger.topic}, product ${trigger.productId ?? '(store-wide)'}.`,
    product ? `\nProduct page:\n${productSheet(product, view)}` : '',
    related.length ? `\nItems inside it:\n${related.map((p) => productSheet(p, view)).join('\n\n')}` : '',
    `\nOther catalog items: ${view.products.filter((p) => !p.components && p.id !== trigger.productId).map((p) => `${p.id} "${p.name}" RM${p.base_price.toFixed(2)}`).join('; ')}`,
    `\nMerchant's rules (markdown, written by the merchant):\n${merchantRules.trim() || '(none)'}`,
    `\nEarlier fixes for this problem:\n${attempts.map(describeAttempt).join('\n') || '(none)'}`,
    `\nConversations (${convos.length}):\n${convos.map((c) => `--- ${c.enquiryId}\n${renderConversation(c, 1500)}`).join('\n')}`,
  ].join('\n');
}

/** The model's answer, checked: a known fix, real product ids, evidence quoted from these conversations. */
export function cleanPlan(raw: Record<string, unknown>, trigger: Trigger, view: StoreView, convos: Conversation[], attempts: Attempt[]): Plan {
  const ids = new Set(view.products.map((p) => p.id));
  const lines = new Map(convos.flatMap((c) => c.messages).map((m) => [m.id, m.text]));
  const action = FIX_ACTIONS.includes(raw.action as FixAction) ? (raw.action as FixAction) : 'no_change';
  const productId = typeof raw.productId === 'string' && ids.has(raw.productId) ? raw.productId : trigger.productId;
  const productIds = Array.isArray(raw.productIds) ? [...new Set((raw.productIds as unknown[]).filter((x): x is string => typeof x === 'string' && ids.has(x)))] : [];
  const evidence = (Array.isArray(raw.evidence) ? raw.evidence : [])
    .map((e) => e as { messageId?: unknown })
    .filter((e) => typeof e.messageId === 'string' && lines.has(e.messageId))
    .slice(0, 5)
    .map((e) => ({ messageId: e.messageId as string, quote: lines.get(e.messageId as string)! }));
  const reasoning = (Array.isArray(raw.reasoning) ? raw.reasoning : []).filter((x): x is string => typeof x === 'string').slice(0, 8);
  return {
    diagnosis: {
      id: `diag_${trigger.id}_${attempts.length + 1}`,
      triggerId: trigger.id,
      rootCause: typeof raw.rootCause === 'string' ? raw.rootCause : `${trigger.count} customers asked about ${trigger.topic}`,
      evidence: evidence.length ? evidence : fallbackEvidence(convos),
      reasoning: [...reasoning, ...attempts.map(describeAttempt)],
    },
    action, productId, productIds,
    why: typeof raw.why === 'string' ? raw.why : '',
    by: 'llm',
  };
}

function fallbackEvidence(convos: Conversation[]): Diagnosis['evidence'] {
  return convos.flatMap((c) => c.messages.filter((m) => m.from === 'customer').slice(0, 1)).slice(0, 3).map((m) => ({ messageId: m.id, quote: m.text }));
}

/** Without a model: the topic's usual fix where it needs no writing beyond catalog facts, else no change. */
export function diagnoseByRules(trigger: Trigger, convos: Conversation[], attempts: Attempt[] = []): Plan {
  const usual = DEFAULT_ACTION[trigger.topic as AgentTopic] ?? 'no_change';
  const action: FixAction = usual === 'rewrite_description' ? usual : 'no_change';
  return {
    diagnosis: {
      id: `diag_${trigger.id}_${attempts.length + 1}`,
      triggerId: trigger.id,
      rootCause: `${trigger.count} customers asked about ${trigger.topic} on ${trigger.productId ?? 'the store'}`,
      evidence: fallbackEvidence(convos),
      reasoning: ['no model: the usual fix for this topic, from catalog facts only', ...attempts.map(describeAttempt)],
    },
    action, productId: trigger.productId, productIds: [],
    why: action === 'no_change' ? `no model to write a ${usual} fix` : 'answer the questions on the page from catalog facts',
    by: 'rules',
  };
}

export async function diagnose(llm: Llm, trigger: Trigger, view: StoreView, convos: Conversation[], attempts: Attempt[], merchantRules: string): Promise<Plan> {
  if (llm.enabled) {
    try {
      const raw = await askJson<Record<string, unknown>>(llm, DIAGNOSE_SYSTEM, diagnosePrompt(trigger, view, convos, attempts, merchantRules));
      return cleanPlan(raw, trigger, view, convos, attempts);
    } catch {
      // fall through
    }
  }
  return diagnoseByRules(trigger, convos, attempts);
}
