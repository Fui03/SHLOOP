/**
 * Plain-language labels for what the agent finds, so the merchant never reads an internal id.
 */
import type { OptionGroup, Patch, Product, Topic, VerdictStatus } from '@contracts/index.js';

export const TOPIC_LABEL: Record<Topic, string> = {
  product_name_misleading: 'Name is unclear',
  product_description_misleading: 'Description is unclear',
  policy_misleading: 'Policy is unclear',
  bundle_offer: 'Wants a bundle deal',
  bundle_swap: 'Wants to swap an item in the bundle',
  item_not_found: 'Asked for something you don’t sell',
  none: 'Other',
};

/** One line on what a topic covers, shown under each question category. */
export const TOPIC_HINT: Record<Topic, string> = {
  bundle_swap: 'Asked to change an item inside a bundle',
  bundle_offer: 'Asked for a deal when buying items together',
  product_description_misleading: 'The description didn’t answer them: size, warmth, material, care…',
  product_name_misleading: 'The product name confused them',
  policy_misleading: 'Delivery, pickup, exchange or payment',
  item_not_found: 'Asked for something the store doesn’t sell',
  none: 'Greetings, thanks and other messages',
};

export const VERDICT_LABEL: Record<VerdictStatus, string> = {
  needs_approval: 'Needs your approval',
  pass: 'Testing automatically',
  fail: 'Blocked by your rules',
};

const optionValues = (g: OptionGroup) => g.values ?? g.slots?.[0]?.values ?? [];

const valueLabel = (v: { id: string; label?: string }) => v.label ?? v.id;

/** Unordered picks of `slots` items from `n` choices, repeats allowed: grey+black counts once. */
export function combinations(n: number, slots: number): number {
  let c = 1;
  for (let i = 0; i < slots; i++) c = (c * (n + i)) / (i + 1);
  return Math.round(c);
}

/** One sentence on what a patch would change on the shop page. */
export function describePatch(patch: Patch, products: Product[]): string {
  const target = patch.target.startsWith('product:') ? patch.target.slice('product:'.length) : null;
  const name = target ? products.find((p) => p.id === target)?.name ?? target : 'the store page';
  const p = patch.payload as Record<string, unknown>;
  switch (patch.type) {
    case 'add_option_group': {
      const g = p as unknown as OptionGroup;
      const values = optionValues(g).map(valueLabel);
      if (g.type === 'slots' && g.count) {
        return `Adds “${g.label}” to ${name}: buyers pick each of ${g.count} items from ${values.join(', ')} (${combinations(values.length, g.count)} combinations).`;
      }
      return `Adds “${g.label}” to ${name}: ${values.join(', ')}.`;
    }
    case 'add_faq':
      return `Adds a question to ${name}: “${String(p.q)}”`;
    case 'add_info_block':
      return `Adds a “${String(p.title)}” section to ${name}.`;
    case 'update_content':
      return `Rewrites the ${String(p.field)} of ${name}: “${String(p.value)}”`;
    case 'add_bundle':
      return `Creates a new bundle “${String(p.name)}”.`;
    case 'update_bundle_components':
      return `Changes what goes inside ${name}.`;
    case 'draft_policy':
      return `Drafts a policy for you to review: “${String(p.title)}”.`;
    default:
      return `Changes ${name}.`;
  }
}

/** The product a proposal is about, from its first product-targeted patch. */
export function proposalProductId(patches: Patch[]): string | null {
  const t = patches.find((x) => x.target.startsWith('product:'))?.target;
  return t ? t.slice('product:'.length) : null;
}
