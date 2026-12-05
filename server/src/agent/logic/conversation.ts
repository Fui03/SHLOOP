/**
 * Conversations (enquiries) as the agent reads them, and the catalog summary every prompt gets. Owner: Brian.
 * A conversation can be about several products; the tagger returns one (product, topic) pair per problem in it.
 */
import type { Product, StoreView } from '../../contracts/index.js';

export interface ConvoMessage { id: string; from: 'customer' | 'staff'; text: string; productId: string | null; at: string }
export interface Conversation { enquiryId: string; customerId: string; messages: ConvoMessage[] }

/** The conversation as lines the model reads: "[eq_0001_002] customer (about W04): text". */
export function renderConversation(c: Conversation, maxChars = 2500): string {
  const lines = c.messages.map((m) => `[${m.id}] ${m.from}${m.productId ? ` (about ${m.productId})` : ''}: ${m.text.replace(/\s+/g, ' ').trim()}`);
  let out = lines.join('\n');
  if (out.length > maxChars) out = `${out.slice(0, maxChars)}\n…(cut)`;
  return out;
}

const isBundle = (p: Product) => Boolean(p.components);

/** One line per product: id, kind, name, price, and for a bundle what is inside it. */
export function catalogLines(view: StoreView): string {
  const name = (id: string) => view.products.find((p) => p.id === id)?.name ?? id;
  return view.products
    .map((p) => {
      const inside = p.components ? ` · contains ${p.components.slots.map((s) => `${s.slot}=${s.product_id} ${name(s.product_id)}`).join(', ')}` : '';
      return `${p.id} · ${isBundle(p) ? 'bundle' : 'item'} · "${p.name}" · RM${p.base_price.toFixed(2)}${inside}`;
    })
    .join('\n');
}

/** Everything a shopper can read about one product, plus the facts in the catalog the agent may quote. */
export function productSheet(p: Product, view: StoreView): string {
  const name = (id: string) => view.products.find((x) => x.id === id)?.name ?? id;
  const lines = [
    `id: ${p.id} (${isBundle(p) ? 'bundle' : 'item'}, category ${p.category}), price RM${p.base_price.toFixed(2)}`,
    `name: ${p.name}`,
    `page title: ${p.page.title}${p.page.subtitle ? ` · subtitle: ${p.page.subtitle}` : ''}`,
    `description: ${p.page.description}`,
    `options: ${p.page.option_groups.map((g) => `${g.label} [${(g.values ?? g.slots?.flatMap((s) => s.values) ?? []).map((v) => v.id).join(', ')}]`).join('; ') || 'none'}`,
  ];
  if (p.components) {
    const extra = (s: object) => Object.entries(s).filter(([k, v]) => !['slot', 'product_id'].includes(k) && typeof v === 'string').map(([k, v]) => `${k} ${v}`).join(', ');
    lines.push(`inside the bundle (slot = item): ${p.components.slots.map((s) => `${s.slot} = ${s.product_id} ${name(s.product_id)}${extra(s) ? ` (${extra(s)})` : ''}`).join('; ')}`);
  }
  lines.push(`catalog facts: ${JSON.stringify(p.attributes)}`);
  return lines.join('\n');
}
