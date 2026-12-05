/**
 * Plan → proposal (patches). Owner: Brian.
 *
 *   rename               update_content { field: 'name' }          on the product
 *   rewrite_description  update_content { field: 'description' }   on the product
 *   add_swap_option      add_option_group (type 'slots')            on the bundle: a slot can take other items, or
 *                                                                   its item's other colours / grades / styles
 *   new_bundle           add_bundle { id, name, items, price }      a new product made of catalog items
 *
 * The model writes only words (a name, a description, labels). Everything with a price is computed here from the
 * catalog and the seller's rules: a swap costs the difference in base price (never below 0), a new bundle costs the
 * sum of its items less the seller's max bundle discount (rules.json → bundles.max_discount_pct). Without a model a
 * description is rewritten by appending the catalog's own facts; other fixes need the model.
 */
import type { OptionGroup, Patch, Product, Proposal, Rules, StoreView, Trigger } from '../../contracts/index.js';
import { type Conversation, productSheet, renderConversation } from './conversation.js';
import type { Plan } from './diagnose.js';
import { askJson, type Llm } from './llm-json.js';

const round2 = (x: number) => Math.round(x * 100) / 100;
const productOf = (view: StoreView, id: string | null) => view.products.find((p) => p.id === id);

/** The words a fix needs, as the model writes them. */
export interface Draft { name?: string; description?: string; label?: string; items?: { productId: string; quantity: number }[]; swaps?: { slot: string; productIds?: string[]; values?: string[] }[]; hypothesis?: string }

export const PROPOSE_SYSTEM = `You write the change to a product page that a store agent has decided on. Customers read only the product's NAME and DESCRIPTION, so make those do the work.
Rules:
- Use only facts from the product sheet and catalog (sizes, fit, material, warmth ratings, care, what's inside). Never invent prices, discounts, delivery promises, guarantees or claims like "waterproof" unless the catalog says so; respect the merchant's rules.
- Names: short (under 60 characters), plain, say what the product is. Descriptions: 2–4 friendly sentences that answer what the customers asked, keeping what was true in the old description.
- Answer JSON only, with the fields for the requested fix:
  rename → {"name":"…","hypothesis":"…"}
  rewrite_description → {"description":"…","hypothesis":"…"}
  add_swap_option → {"label":"Swap the socks","swaps":[{"slot":"<slot id inside the bundle>","productIds":["<other catalog item id>"],"values":["<colour/grade/style value id of the slot's item>"]}],"description":"<optional updated description mentioning the choice>","hypothesis":"…"}
    (productIds swaps the slot's item for another item; values lets customers pick the slot item's own colour, grade or style. Use ids exactly as in the sheets. Prices are added for you.)
  new_bundle → {"name":"…","items":[{"productId":"W04","quantity":1}],"description":"…","hypothesis":"…"}
- hypothesis: one sentence, "If we …, fewer customers will need to ask about … / more will buy …".`;

export function proposePrompt(plan: Plan, trigger: Trigger, view: StoreView, convos: Conversation[], merchantRules: string): string {
  const product = productOf(view, plan.productId);
  const involved = plan.productIds.map((id) => productOf(view, id)).filter((p): p is Product => Boolean(p));
  return [
    `Fix: ${plan.action} on ${plan.productId ?? 'the store'} (topic ${trigger.topic}). Root cause: ${plan.diagnosis.rootCause}. Why this fix: ${plan.why}`,
    product ? `\nProduct sheet:\n${productSheet(product, view)}` : '',
    involved.length ? `\nItems involved:\n${involved.map((p) => productSheet(p, view)).join('\n\n')}` : '',
    `\nMerchant's rules:\n${merchantRules.trim() || '(none)'}`,
    `\nEarlier attempts on this problem (don't repeat what got them rejected):\n${plan.diagnosis.reasoning.filter((r) => r.startsWith('earlier fix')).join('\n') || '(none)'}`,
    `\nWhat customers said (${convos.length} conversations):\n${convos.slice(0, 6).map((c) => renderConversation(c, 800)).join('\n---\n')}`,
  ].join('\n');
}

/** The seller's discount for a new bundle, in percent (0 when the rules don't set one). */
export function bundleDiscountPct(rules: Rules): number {
  const pct = (rules.bundles as { max_discount_pct?: unknown } | undefined)?.max_discount_pct;
  return typeof pct === 'number' && pct > 0 ? pct : 0;
}

/** Sentences built from the product's catalog facts (fit, sizing, material, care…), for a description without a model. */
export function catalogFacts(p: Product): string {
  const text = (v: unknown): string | null =>
    typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { default?: unknown }).default === 'string' ? (v as { default: string }).default : null;
  const labels: [string, string][] = [['fit', 'Fit'], ['size_rule', 'Sizing'], ['size', 'Size'], ['material', 'Material'], ['warmth', 'Warmth'], ['care', 'Care']];
  return labels
    .map(([key, label]) => [label, text(p.attributes[key])] as const)
    .filter(([, v]) => v && v.length > 2 && !/^[A-Z]\d{2}$/.test(v))
    .map(([label, v]) => `${label}: ${v!.replace(/\.$/, '')}.`)
    .join(' ');
}

interface RuleValue { id: string; surcharge?: number }
interface BundleOptionRule { product_id: string; group_type: string; allowed_values?: RuleValue[]; per_slot?: { slot: string; allowed_values: RuleValue[] }[] }

/**
 * Swap groups for a bundle: one per kind of choice the model asked for: other ITEMS in a slot (priced at the catalog
 * difference), or the slot item's own COLOUR / GRADE / STYLE values. A variant's surcharge is the seller's listed one
 * (rules.json → option_rules) when the bundle has a rule (values it doesn't list are dropped), else the difference in
 * the item's grade prices, else 0 for a colour or style. Unavailable values (rules.unavailable) are never offered.
 */
export function swapGroups(bundle: Product, draft: Draft, view: StoreView, rules: Rules, tag: string): OptionGroup[] {
  const unavailable = new Set(((rules.unavailable as { token: string }[] | undefined) ?? []).map((u) => u.token.split(':').pop()!.toLowerCase()));
  const bundleRules = ((rules.option_rules as BundleOptionRule[] | undefined) ?? []).filter((r) => r.product_id === bundle.id && r.group_type === 'slots');
  const ruleValue = (slot: string, id: string): RuleValue | null | undefined => {
    if (!bundleRules.length) return undefined; // no rule: price from the catalog
    for (const r of bundleRules) {
      const list = r.per_slot ? (r.per_slot.find((x) => x.slot === slot)?.allowed_values ?? []) : (r.allowed_values ?? []);
      const hit = list.find((a) => a.id === id);
      if (hit) return hit;
    }
    return null; // the seller's rules don't allow it
  };
  const byKind = new Map<string, { label: string; slots: NonNullable<OptionGroup['slots']> }>();
  const add = (kind: string, label: string, slot: string, current: { id: string; label: string }, values: { id: string; label: string; surcharge: number }[]) => {
    if (!values.length) return;
    const g = byKind.get(kind) ?? { label, slots: [] };
    g.slots.push({ slot, default: current.id, values: [{ ...current, surcharge: 0 }, ...values] });
    byKind.set(kind, g);
  };
  for (const s of bundle.components!.slots) {
    const wish = (draft.swaps ?? []).filter((x) => x.slot === s.slot);
    if (!wish.length) continue;
    const item = productOf(view, s.product_id);
    // other items in this slot
    const items = wish.flatMap((w) => w.productIds ?? [])
      .map((id) => productOf(view, id))
      .filter((p): p is Product => Boolean(p) && !p!.components && p!.id !== s.product_id)
      .map((p) => ({ id: p.id, label: p.name, surcharge: round2(Math.max(0, p.base_price - (item?.base_price ?? 0))) }));
    add('items', draft.label?.trim() || 'Swap an item', s.slot, { id: s.product_id, label: item?.name ?? s.product_id }, [...new Map(items.map((v) => [v.id, v])).values()]);
    // the item's own variants (colour, grade, style)
    if (!item) continue;
    const grades = (item.attributes.grade_prices ?? {}) as Record<string, number>;
    for (const g of item.page.option_groups.filter((x) => x.type === 'single' && x.id !== 'size')) {
      // the model may name a value by id ("extra") or by its label ("Extra Warm", "Extra Warm (-5 to 0°C)")
      const key = (x: string) => x.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      const resolve = (raw: string) => g.values?.find((x) => key(x.id) === key(raw) || (x.label && key(x.label) === key(raw)))?.id;
      const wanted = new Set(wish.flatMap((w) => w.values ?? []).map(resolve).filter((v): v is string => Boolean(v)));
      if (!wanted.size) continue;
      const currentId = String((s as unknown as Record<string, unknown>)[g.id] ?? g.default ?? g.values?.[0]?.id);
      const labelOf = (id: string) => g.values?.find((x) => x.id === id)?.label ?? id;
      const values = [...wanted]
        .filter((id) => id !== currentId && !unavailable.has(id.toLowerCase()))
        .map((id) => {
          const rule = ruleValue(s.slot, id);
          if (rule === null) return null;
          const surcharge = rule ? (rule.surcharge ?? 0) : grades[id] !== undefined && grades[currentId] !== undefined ? Math.max(0, grades[id] - grades[currentId]) : 0;
          return { id, label: labelOf(id), surcharge: round2(surcharge) };
        })
        .filter((v): v is { id: string; label: string; surcharge: number } => v !== null);
      add(g.id, g.label, s.slot, { id: currentId, label: labelOf(currentId) }, values);
    }
  }
  return [...byKind.entries()].map(([kind, g]) => ({
    id: `${kind === 'items' ? 'swap' : kind}_${tag}`, label: g.label, type: 'slots' as const, required: false, slots: g.slots,
    max_total_surcharge: round2(g.slots.reduce((sum, s) => sum + Math.max(...s.values.map((v) => v.surcharge ?? 0)), 0)),
  }));
}

/** Build the patches for a plan from the model's words (or catalog facts), with prices from the catalog only. */
export function buildPatches(plan: Plan, draft: Draft, view: StoreView, rules: Rules, tag: string): Patch[] {
  const product = productOf(view, plan.productId);
  const ref = (id: string) => `catalog:${id}`;
  switch (plan.action) {
    case 'rename':
      if (!product || !draft.name) return [];
      return [{ id: `patch_${tag}`, type: 'update_content', target: `product:${product.id}`, payload: { field: 'name', value: draft.name.trim() }, sourceRefs: [ref(product.id)] }];
    case 'rewrite_description':
      if (!product || !draft.description) return [];
      return [{ id: `patch_${tag}`, type: 'update_content', target: `product:${product.id}`, payload: { field: 'description', value: draft.description.trim() }, sourceRefs: [ref(product.id)] }];
    case 'add_swap_option': {
      if (!product?.components) return [];
      const groups = swapGroups(product, draft, view, rules, tag);
      if (!groups.length) return [];
      const patches: Patch[] = groups.map((group, i) => ({
        id: `patch_${tag}${i ? `_${i + 1}` : ''}`, type: 'add_option_group', target: `product:${product.id}`, payload: group,
        sourceRefs: [ref(product.id), ...new Set(group.slots!.flatMap((s) => s.values.map((v) => (productOf(view, v.id) ? ref(v.id) : `catalog:${product.components!.slots.find((x) => x.slot === s.slot)?.product_id}`))))],
      }));
      if (draft.description) patches.push({ id: `patch_${tag}_desc`, type: 'update_content', target: `product:${product.id}`, payload: { field: 'description', value: draft.description.trim() }, sourceRefs: [ref(product.id)] });
      return patches;
    }
    case 'new_bundle': {
      const asked = draft.items?.length ? draft.items : plan.productIds.map((productId) => ({ productId, quantity: 1 }));
      const items = asked
        .map((x) => ({ product: productOf(view, x.productId), quantity: Math.max(1, Math.min(4, Math.round(x.quantity || 1))) }))
        .filter((x): x is { product: Product; quantity: number } => Boolean(x.product) && !x.product!.components);
      const merged = [...new Map(items.map((x) => [x.product.id, x])).values()];
      if (merged.reduce((n, x) => n + x.quantity, 0) < 2 || !draft.name) return [];
      const sum = merged.reduce((s, x) => s + x.product.base_price * x.quantity, 0);
      const id = `B_${merged.map((x) => x.product.id).sort().join('_')}`;
      const payload = {
        id, name: draft.name.trim(), items: merged.map((x) => ({ product_id: x.product.id, quantity: x.quantity })),
        price: round2(sum * (1 - bundleDiscountPct(rules) / 100)),
        ...(draft.description ? { description: draft.description.trim() } : {}),
      };
      return [{ id: `patch_${tag}`, type: 'add_bundle', target: `product:${id}`, payload, sourceRefs: merged.map((x) => ref(x.product.id)) }];
    }
    default:
      return [];
  }
}

/** Write the proposal for a plan. Returns null when the plan is no_change or nothing usable came back. */
export async function propose(
  llm: Llm, plan: Plan, trigger: Trigger, view: StoreView, rules: Rules, convos: Conversation[], merchantRules: string, attempt: number,
): Promise<{ proposal: Proposal; by: 'llm' | 'rules' } | null> {
  if (plan.action === 'no_change') return null;
  const tag = `${plan.diagnosis.id.replace(/^diag_/, '')}`;
  let draft: Draft | null = null;
  let by: 'llm' | 'rules' = 'llm';
  if (llm.enabled) {
    try {
      draft = await askJson<Draft>(llm, PROPOSE_SYSTEM, proposePrompt(plan, trigger, view, convos, merchantRules));
    } catch {
      draft = null;
    }
  }
  if (!draft) {
    by = 'rules';
    const product = productOf(view, plan.productId);
    const facts = product ? catalogFacts(product) : '';
    if (plan.action !== 'rewrite_description' || !product || !facts) return null;
    draft = { description: `${product.page.description.trim()} ${facts}`, hypothesis: `Putting the catalog's facts in the description of ${product.name} answers "${trigger.topic}" without asking` };
  }
  const patches = buildPatches(plan, draft, view, rules, tag);
  if (!patches.length) return null;
  return {
    proposal: {
      id: `prop_${plan.diagnosis.id}`,
      diagnosisId: plan.diagnosis.id,
      hypothesis: draft.hypothesis?.trim() || `${plan.action} on ${plan.productId}${attempt > 1 ? ` (attempt ${attempt})` : ''}`,
      patches,
      createdAt: new Date().toISOString(),
    },
    by,
  };
}
