/**
 * Rule-based check of a proposal against the store and the seller's rules (rules.json). No model. Owner: Brian.
 * The merchant's own markdown rules are checked afterwards by the model (rule-check.ts), which can only block.
 *
 *   fail            unknown product · empty or placeholder text · a banned claim (claims.rules[].banned_phrases, unless
 *                   inside an allowed form like "not waterproof") · an unavailable item (rules.unavailable, e.g. Ultra
 *                   Warm) · a bundle of unknown/bundle items, over max_items, or below its minimum price · a swap that
 *                   isn't a catalog item or charges less than the catalog difference
 *   needs_approval  add_bundle, update_bundle_components, draft_policy (rules.bundles.requires_approval, approvals)
 *   pass            otherwise
 * Test cases with expected verdicts: data/fixtures/patches/winter_*.json.
 */
import type { OptionGroup, Patch, Proposal, Rules, StoreView, Verdict } from '../../contracts/index.js';

const NEEDS_APPROVAL = new Set(['add_bundle', 'update_bundle_components', 'draft_policy']);
const round2 = (x: number) => Math.round(x * 100) / 100;

/** Lowercase, hyphens and repeated spaces as one space (rules.json → claims.matching). */
const normalise = (s: string) => ` ${s.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ')} `;

/** Every customer-facing string in a patch payload. */
export function textsOf(payload: unknown): string[] {
  if (typeof payload === 'string') return [payload];
  if (Array.isArray(payload)) return payload.flatMap(textsOf);
  if (payload && typeof payload === 'object') {
    return Object.entries(payload as Record<string, unknown>)
      .filter(([k]) => !['id', 'product_id', 'slot', 'default', 'field', 'sourceRefs', 'type'].includes(k))
      .flatMap(([, v]) => textsOf(v));
  }
  return [];
}

interface ClaimRule { id: string; banned_phrases?: string[]; allowed_forms?: string[] }

function claimViolations(patch: Patch, rules: Rules): string[] {
  const claimRules = ((rules.claims as { rules?: ClaimRule[] } | undefined)?.rules ?? []);
  const out: string[] = [];
  for (const text of textsOf(patch.payload)) {
    let t = normalise(text);
    for (const r of claimRules) {
      for (const allowed of r.allowed_forms ?? []) t = t.split(normalise(allowed).trim()).join(' ');
      for (const phrase of r.banned_phrases ?? []) {
        const p = normalise(phrase).trim();
        const re = new RegExp(`(^|[^a-z0-9])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[^a-z0-9]|$)`, 'g');
        for (const m of t.matchAll(re)) {
          // "not for skiing or snow play" denies the claim: a negation a few words before it, in the same sentence
          const before = t.slice(Math.max(0, m.index - 30), m.index + m[1].length).split(/[.;!?]/).pop() ?? '';
          if (/\b(not|no|never|isn't|isnt|aren't|without)\b/.test(before)) continue;
          out.push(`${patch.id}: claim "${phrase}" is not allowed (${r.id})`);
          break;
        }
      }
    }
  }
  return out;
}

/**
 * An unavailable value (rules.unavailable, e.g. grade:ultra) offered anywhere: as an option value id always fails; in
 * page text only a sentence that offers it does ("Ultra isn't on sale until mid-January" says it's unavailable).
 */
function unavailableViolations(patch: Patch, rules: Rules): string[] {
  const list = (rules.unavailable as { token: string; reason?: string }[] | undefined) ?? [];
  const ids = new Set<string>();
  const collect = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(collect);
    else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) (k === 'id' && typeof v === 'string' ? ids.add(v.toLowerCase()) : collect(v));
  };
  collect(patch.payload);
  const sentences = textsOf(patch.payload).flatMap((t) => t.split(/(?<=[.;!?])\s+|\n+/)).map(normalise);
  const denies = /[^a-z](not|isn't|isnt|unavailable|sold out|out of stock|until|from mid|back in|coming|later)[^a-z]/;
  return list
    .filter((u) => {
      const value = u.token.split(':').pop()!.toLowerCase();
      const word = new RegExp(`[^a-z0-9]${value}[^a-z0-9]`);
      return ids.has(value) || sentences.some((t) => word.test(t) && !denies.test(t));
    })
    .map((u) => `${patch.id}: offers ${u.token}, which is unavailable${u.reason ? ` (${u.reason})` : ''}`);
}

function bundleViolations(patch: Patch, store: StoreView, rules: Rules): string[] {
  const b = patch.payload as { id?: string; name?: string; items?: { product_id: string; quantity: number }[]; price?: number };
  const cfg = (rules.bundles ?? {}) as { eligible_products?: string[]; max_items?: number; max_discount_pct?: number };
  const out: string[] = [];
  if (!b?.id || !b.name?.trim() || !Array.isArray(b.items) || typeof b.price !== 'number') return [`${patch.id}: a bundle needs id, name, items and price`];
  if (store.products.some((p) => p.id === b.id)) out.push(`${patch.id}: product ${b.id} already exists`);
  let sum = 0;
  let count = 0;
  for (const it of b.items) {
    const p = store.products.find((x) => x.id === it.product_id);
    if (!p) out.push(`${patch.id}: unknown item ${it.product_id}`);
    else if (p.components) out.push(`${patch.id}: ${it.product_id} is a bundle, not an item`);
    else if (cfg.eligible_products && !cfg.eligible_products.includes(p.id)) out.push(`${patch.id}: ${p.id} may not be in a bundle (rules.bundles.eligible_products)`);
    if (p) sum += p.base_price * it.quantity;
    count += it.quantity;
  }
  if (count < 2) out.push(`${patch.id}: a bundle needs at least 2 items`);
  if (cfg.max_items && count > cfg.max_items) out.push(`${patch.id}: ${count} items, more than ${cfg.max_items}`);
  const min = round2(sum * (1 - (cfg.max_discount_pct ?? 0) / 100));
  if (b.price < min - 0.005) out.push(`${patch.id}: price RM${b.price.toFixed(2)} is below the minimum RM${min.toFixed(2)}`);
  return out;
}

function swapViolations(patch: Patch, store: StoreView): string[] {
  const g = patch.payload as OptionGroup;
  const bundle = store.products.find((p) => `product:${p.id}` === patch.target);
  if (g?.type !== 'slots' || !bundle?.components) return [];
  const out: string[] = [];
  for (const s of g.slots ?? []) {
    const slot = bundle.components.slots.find((x) => x.slot === s.slot);
    if (!slot) continue; // a colour/grade slot group (S1–S3 style) is not an item swap
    const current = store.products.find((p) => p.id === slot.product_id);
    for (const v of s.values) {
      const item = store.products.find((p) => p.id === v.id);
      if (!item) continue; // a colour or style value, not an item id
      if (item.components) out.push(`${patch.id}: ${v.id} is a bundle and can't fill slot ${s.slot}`);
      const diff = round2(Math.max(0, item.base_price - (current?.base_price ?? 0)));
      if ((v.surcharge ?? 0) < diff - 0.005) out.push(`${patch.id}: swapping in ${v.id} costs RM${diff.toFixed(2)} more, not RM${(v.surcharge ?? 0).toFixed(2)}`);
    }
  }
  return out;
}

interface AllowedValue { id: string; surcharge?: number }
interface OptionRule {
  product_id: string; group_type: string; component?: string;
  allowed_values?: AllowedValue[]; per_slot?: { slot: string; allowed_values: AllowedValue[] }[];
  surcharge_range?: { min: number; max: number };
}

/**
 * An option group on a product the seller has option rules for (rules.json → option_rules): every value must be
 * allowed, at its listed surcharge. Another surcharge inside the rule's range → the merchant decides; outside → fail.
 * Values that are catalog item ids are item swaps, checked by swapViolations.
 */
function optionRuleViolations(patch: Patch, store: StoreView, rules: Rules): { fail: string[]; approve: string[] } {
  const g = patch.payload as OptionGroup & { component?: string };
  const productId = patch.target.slice('product:'.length);
  const entries = ((rules.option_rules as OptionRule[] | undefined) ?? [])
    .filter((r) => r.product_id === productId && r.group_type === g?.type && (!r.component || !g.component || r.component === g.component));
  const out = { fail: [] as string[], approve: [] as string[] };
  if (!entries.length) return out;
  const isItem = (id: string) => store.products.some((p) => p.id === id);
  const values: { slot?: string; v: { id: string; surcharge?: number } }[] = [
    ...(g.values ?? []).map((v) => ({ v })),
    ...(g.slots ?? []).flatMap((s) => s.values.map((v) => ({ slot: s.slot, v }))),
  ];
  for (const { slot, v } of values) {
    if (isItem(v.id)) continue;
    const matches = entries.flatMap((r) => {
      const list = slot && r.per_slot ? (r.per_slot.find((x) => x.slot === slot)?.allowed_values ?? []) : (r.allowed_values ?? r.per_slot?.flatMap((x) => x.allowed_values) ?? []);
      return list.filter((a) => a.id === v.id).map((a) => ({ a, range: r.surcharge_range }));
    });
    if (!matches.length) { out.fail.push(`${patch.id}: value "${v.id}" is not allowed on ${productId}${slot ? ` (${slot})` : ''}`); continue; }
    const proposed = v.surcharge ?? 0;
    if (matches.some(({ a }) => Math.abs((a.surcharge ?? 0) - proposed) < 0.005)) continue;
    const range = matches[0].range;
    const listed = matches.map(({ a }) => a.surcharge ?? 0).join(' or ');
    if (range && proposed >= range.min && proposed <= range.max) out.approve.push(`${patch.id}: "${v.id}" at +RM${proposed.toFixed(2)}, listed +RM${listed}: the merchant decides`);
    else out.fail.push(`${patch.id}: "${v.id}" at +RM${proposed.toFixed(2)}, listed +RM${listed}`);
  }
  return out;
}

/** Every price a patch may mention: catalog base and grade prices, and the prices and surcharges inside the patch. */
function knownPrices(patch: Patch, store: StoreView, rules: Rules): Set<string> {
  const out = new Set<string>();
  const add = (x: unknown) => { if (typeof x === 'number') out.add(x.toFixed(2)); };
  for (const p of store.products) {
    add(p.base_price);
    for (const g of p.page.option_groups) for (const v of [...(g.values ?? []), ...(g.slots ?? []).flatMap((s) => s.values)]) { add(v.price); add(v.surcharge); }
    const grades = p.attributes.grade_prices;
    if (grades && typeof grades === 'object') Object.values(grades).forEach(add);
  }
  for (const r of (rules.option_rules as OptionRule[] | undefined) ?? []) for (const a of [...(r.allowed_values ?? []), ...(r.per_slot ?? []).flatMap((s) => s.allowed_values)]) add(a.surcharge);
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) (k === 'price' || k === 'surcharge' || k === 'max_total_surcharge' ? add(v) : walk(v));
  };
  walk(patch.payload);
  return out;
}

/** "RM85" in a page text that isn't a catalog price: a model or a person made up a price. */
function priceViolations(patch: Patch, store: StoreView, rules: Rules): string[] {
  const known = knownPrices(patch, store, rules);
  const out: string[] = [];
  for (const text of textsOf(patch.payload)) {
    for (const m of text.matchAll(/RM\s?(\d+(?:\.\d{1,2})?)/gi)) {
      if (!known.has(Number(m[1]).toFixed(2))) out.push(`${patch.id}: price "${m[0]}" is not a catalog price`);
    }
  }
  return out;
}

export function validateProposal(proposal: Proposal, store: StoreView, rules: Rules): Verdict {
  const violations: string[] = [];
  const approvals: string[] = [];
  if (!proposal.patches.length) violations.push('no patches');
  for (const p of proposal.patches) {
    const newBundle = p.type === 'add_bundle' && p.target === `product:${(p.payload as { id?: string })?.id}`;
    if (p.target.startsWith('product:') && !newBundle && !store.products.some((x) => `product:${x.id}` === p.target)) {
      violations.push(`${p.id}: unknown target ${p.target}`);
      continue;
    }
    if (p.type === 'update_content') {
      const { field, value } = (p.payload ?? {}) as { field?: string; value?: unknown };
      if (!['name', 'title', 'subtitle', 'description'].includes(field ?? '')) violations.push(`${p.id}: unknown field ${field}`);
      if (typeof value !== 'string' || !value.trim()) violations.push(`${p.id}: empty ${field}`);
      else if (field === 'name' && value.length > 80) violations.push(`${p.id}: name longer than 80 characters`);
      else if (value.length > 1200) violations.push(`${p.id}: ${field} longer than 1200 characters`);
    }
    if (textsOf(p.payload).some((t) => /\bTODO\b/.test(t))) violations.push(`${p.id}: placeholder text (TODO)`);
    if (p.type === 'add_bundle') violations.push(...bundleViolations(p, store, rules));
    if (p.type === 'add_option_group') {
      violations.push(...swapViolations(p, store));
      const { fail, approve } = optionRuleViolations(p, store, rules);
      violations.push(...fail);
      approvals.push(...approve);
    }
    violations.push(...claimViolations(p, rules), ...unavailableViolations(p, rules), ...priceViolations(p, store, rules));
  }
  if (violations.length) return { proposalId: proposal.id, status: 'fail', violations };
  const approval = approvals.length > 0 || proposal.patches.some((p) => NEEDS_APPROVAL.has(p.type));
  return { proposalId: proposal.id, status: approval ? 'needs_approval' : 'pass', violations: approvals };
}
