/**
 * Counts distinct customers per (product, topic) and fires once a pair reaches the threshold. Owner: Brian.
 * Team plan: "each product_id problem … reach threshold, trigger diagnose".
 */
import type { Message, TagResult, Topic, Trigger } from '../../contracts/index.js';

export class TriggerCounter {
  private seen = new Map<string, { customers: Set<string>; messageIds: string[]; fired: boolean }>();

  constructor(private readonly threshold = 5) {}

  /** Returns a Trigger the first time a (product, topic) pair reaches the threshold, else null. */
  add(message: Message, tag: TagResult): Trigger | null {
    if (tag.topic === 'none') return null;
    const key = `${tag.productId ?? '*'}|${tag.topic}`;
    const row = this.seen.get(key) ?? { customers: new Set<string>(), messageIds: [], fired: false };
    row.customers.add(message.customerId);
    row.messageIds.push(message.id);
    this.seen.set(key, row);
    if (row.fired || row.customers.size < this.threshold) return null;
    row.fired = true;
    return { id: `trg_${key.replace(/[^a-z0-9]+/gi, '_')}`, productId: tag.productId, topic: tag.topic, count: row.customers.size, messageIds: [...row.messageIds] };
  }

  /** Forget a product's counts (after an A/B test on it ends), so questions asked from now on can trigger again. */
  reset(productId: string | null): void {
    for (const key of [...this.seen.keys()]) if (key.startsWith(`${productId ?? '*'}|`)) this.seen.delete(key);
  }

  /** Forget one (product, topic) pair (after its proposal was rejected), so new customers asking can trigger again. */
  clear(productId: string | null, topic: Topic): void {
    this.seen.delete(`${productId ?? '*'}|${topic}`);
  }

  counts():{ productId: string | null; topic: Topic; customers: number }[] {
    return [...this.seen.entries()].map(([key, v]) => {
      const [pid, topic] = key.split('|');
      return { productId: pid === '*' ? null : pid, topic: topic as Topic, customers: v.customers.size };
    });
  }
}
