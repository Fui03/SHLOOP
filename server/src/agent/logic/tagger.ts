/**
 * Conversation → (product, topic) pairs. Owner: Brian.
 *
 * The agent acts on four topics, each with its own kind of fix (see propose.ts), plus `none`:
 *   product_name_misleading         the name makes buyers expect something else       → rename the product
 *   product_description_misleading  the page doesn't answer a question it should        → rewrite the description
 *   bundle_swap                     wants to add to or swap an item inside a bundle      → a swap option on the bundle
 *   bundle_offer                    wants to buy single items together at a set price    → a new bundle
 *   none                            anything else (order status, promos, policies, "do you sell X", thanks)
 *
 * With a model: one call per conversation, which may name several products, each with its own topic.
 * Without one (no key, tests, or the call fails): keyword rules per customer message.
 */
import type { Message, StoreView, TagResult, Topic } from '../../contracts/index.js';
import { catalogLines, type Conversation, renderConversation } from './conversation.js';
import { askJson, type Llm } from './llm-json.js';

/** The topics the agent tags with (the contract's other topics stay for the answer key and older data). */
export const AGENT_TOPICS = ['product_name_misleading', 'product_description_misleading', 'bundle_swap', 'bundle_offer', 'none'] as const satisfies readonly Topic[];
export type AgentTopic = (typeof AGENT_TOPICS)[number];

/** One problem a conversation raises: which product, which topic, and the line that shows it. */
export interface ConversationTag { productId: string | null; topic: AgentTopic; confidence: number; messageId: string | null; quote?: string }

const RULES: [RegExp, AgentTopic][] = [
  [/\b(swap|change|tukar|instead of|one .* one)\b/i, 'bundle_swap'],
  [/\b(bundle|together|combo|set price|bundle price)\b/i, 'bundle_offer'],
  [/\b(description|says|stated|means)\b/i, 'product_description_misleading'],
];

/** Keyword fallback for one message. */
export function tagByKeywords(message: Message): TagResult {
  const hit = RULES.find(([re]) => re.test(message.text));
  return { messageId: message.id, productId: message.productId, topic: hit?.[1] ?? 'none', confidence: hit ? 0.5 : 0.2 };
}

/** Keyword fallback for a conversation: one tag per (product, topic) its customer messages hit. */
export function tagConversationByKeywords(c: Conversation): ConversationTag[] {
  const out = new Map<string, ConversationTag>();
  for (const m of c.messages) {
    if (m.from !== 'customer') continue;
    const t = tagByKeywords({ id: m.id, enquiryId: c.enquiryId, customerId: c.customerId, productId: m.productId, text: m.text, at: m.at });
    if (t.topic === 'none') continue;
    const key = `${t.productId ?? '*'}|${t.topic}`;
    if (!out.has(key)) out.set(key, { productId: t.productId, topic: t.topic as AgentTopic, confidence: t.confidence, messageId: m.id, quote: m.text });
  }
  return [...out.values()];
}

export const TAGGER_SYSTEM = `You read one customer conversation with an online shop and list the problems in it that the shop's product pages could fix.
Topics (use exactly these ids):
- product_name_misleading: the product's NAME misleads or hides it: the customer expects something it isn't (e.g. "Layer Duo Light = light colour?", "Party Pack is food?", "10 pairs = 10 or 20 pieces?"), or can't find a product the shop does sell because its name doesn't say what it is (e.g. asks for "a longer top that covers the hips" or "thermal pants for men" when such a product exists): tag THAT product.
- product_description_misleading: the customer asks something the product page should already answer (size/fit, material, warmth, care, what's included, how it works) or misreads the description.
- bundle_swap: the customer wants to ADD an item to, or SWAP/CHANGE an item or colour/style inside, an existing BUNDLE (e.g. "1 grey 1 beige can?", "change the socks to knee-high?").
- bundle_offer: the customer wants to buy SEPARATE items together and asks for a set/bundle price, or a set that doesn't exist yet.
- none: order status, delivery dates, payment, promo codes, shipping or return policy, items the shop doesn't sell, restock, thanks, or anything a page change can't fix.
Rules:
- Use only product ids from the catalog. A question about a bundle is tagged with the bundle's id; about one item, that item's id.
- A conversation can raise several problems about different products: one entry per (product, topic). Most raise one or none.
- Read the whole conversation, including staff replies, but tag what the CUSTOMER needed.
- Answer JSON only: {"tags":[{"productId":"W04","topic":"product_description_misleading","confidence":0.0-1.0,"messageId":"<id of the customer line that shows it>","quote":"<that line>"}]}. No problems → {"tags":[]}.`;

export function taggerPrompt(c: Conversation, view: StoreView): string {
  return `Catalog:\n${catalogLines(view)}\n\nConversation ${c.enquiryId} (customer ${c.customerId}):\n${renderConversation(c)}`;
}

/** Keep only well-formed tags: a known product (or none), an agent topic, a message from this conversation. */
export function cleanTags(raw: unknown, c: Conversation, view: StoreView): ConversationTag[] {
  const list = (raw as { tags?: unknown })?.tags;
  if (!Array.isArray(list)) return [];
  const ids = new Set(view.products.map((p) => p.id));
  const msgIds = new Set(c.messages.map((m) => m.id));
  const out = new Map<string, ConversationTag>();
  for (const t of list as Record<string, unknown>[]) {
    const topic = t.topic as AgentTopic;
    if (!AGENT_TOPICS.includes(topic) || topic === 'none') continue;
    const productId = typeof t.productId === 'string' && ids.has(t.productId) ? t.productId : null;
    const messageId = typeof t.messageId === 'string' && msgIds.has(t.messageId) ? t.messageId : null;
    const confidence = typeof t.confidence === 'number' ? Math.max(0, Math.min(1, t.confidence)) : 0.7;
    const key = `${productId ?? '*'}|${topic}`;
    if (!out.has(key)) out.set(key, { productId, topic, confidence, messageId, quote: typeof t.quote === 'string' ? t.quote : undefined });
  }
  return [...out.values()];
}

/** Tag a conversation with the model; keyword rules if the model is off or fails. */
export async function tagConversation(llm: Llm, c: Conversation, view: StoreView): Promise<{ tags: ConversationTag[]; by: 'llm' | 'keywords' }> {
  if (llm.enabled) {
    try {
      return { tags: cleanTags(await askJson(llm, TAGGER_SYSTEM, taggerPrompt(c, view)), c, view), by: 'llm' };
    } catch {
      // fall through to keywords
    }
  }
  return { tags: tagConversationByKeywords(c), by: 'keywords' };
}
