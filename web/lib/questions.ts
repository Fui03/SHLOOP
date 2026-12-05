/**
 * Buyer questions, one row per message the agent tagged. Pure helpers for the Buyer questions page.
 *
 * Source: the event log (GET /api/events) records every `agent.message.tagged` event with the message and the
 * topic the agent gave it, so the dashboard can list every question without a new endpoint.
 */
import type { EventName, LoggedEvent, ProductId, Topic } from '@contracts/index.js';
import type { TopicCount } from './api';

/** EVENTS.messageTagged, spelled out: the web app imports only types from the contracts (Turbopack can't load their .js paths). */
const TAGGED = 'agent.message.tagged' satisfies EventName;

export interface Question {
  id: string;
  text: string;
  /** The product the question is about; null = the whole store (policies, items you don't sell). */
  productId: ProductId | null;
  topic: Topic;
  customerId: string;
  at: string;
}

/** Topics in the order the page shows them. */
export const TOPIC_ORDER: Topic[] = [
  'bundle_swap', 'bundle_offer', 'product_description_misleading', 'product_name_misleading',
  'policy_misleading', 'item_not_found', 'none',
];

export function questionsHref(productId: string | null, topic?: Topic, questionIds: string[] = []): string {
  const path = [productId || 'store', ...(topic ? [topic, ...questionIds] : [])];
  return `/enquiries#${path.map(encodeURIComponent).join('/')}`;
}

export function questionsFromLog(log: LoggedEvent[]): Question[] {
  const out: Question[] = [];
  for (const e of log) {
    if (e.name !== TAGGED) continue;
    const { message, tag } = (e as LoggedEvent<typeof TAGGED>).payload;
    out.push({
      id: message.id, text: message.text, customerId: message.customerId, at: message.at,
      productId: tag.productId ?? message.productId, topic: tag.topic,
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export const buyers = (qs: Question[]) => new Set(qs.map((q) => q.customerId)).size;

/** Questions per product id ('' = whole store). */
export function byProduct(qs: Question[]): Map<string, Question[]> {
  const m = new Map<string, Question[]>();
  for (const q of qs) {
    const k = q.productId ?? '';
    m.set(k, [...(m.get(k) ?? []), q]);
  }
  return m;
}

/** Questions grouped by topic, in TOPIC_ORDER, most recent first inside each group; empty topics left out. */
export function byTopic(qs: Question[]): { topic: Topic; questions: Question[] }[] {
  return TOPIC_ORDER
    .map((topic) => ({ topic, questions: qs.filter((q) => q.topic === topic) }))
    .filter((g) => g.questions.length > 0);
}

/** The agent API's (product, topic) → distinct customers count, with sample questions. */
export function topicCounts(qs: Question[]): TopicCount[] {
  const groups = new Map<string, Question[]>();
  for (const q of qs) {
    if (q.topic === 'none') continue;
    const k = `${q.productId ?? ''}|${q.topic}`;
    groups.set(k, [...(groups.get(k) ?? []), q]);
  }
  return [...groups.values()]
    .map((g) => ({ productId: g[0].productId, topic: g[0].topic, customers: buyers(g), examples: g.slice(0, 3).map((q) => q.text) }))
    .sort((a, b) => b.customers - a.customers);
}
