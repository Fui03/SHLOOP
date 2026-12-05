/**
 * Mock buyer simulator (first cut of docs/SIMULATOR design). Owner: Jing Min.
 *
 * Two kinds of randomness, both seeded so a run is repeatable:
 *   - Who the buyer is (makeBuyers): type, what they want, budget, and their personal rates (curiosity, askPropensity…),
 *     plus their one need. Fixed for the buyer.
 *   - How this visit goes (rollVisit): one die per decision, all thrown up front, before anything is read.
 * A decision compares a die with a rate: "asks" = dice.ask < askPropensity. Twins share both, so in arm A and arm B
 * the same decision gets the same die whatever happened earlier in the visit; a pair can only differ because of the page.
 *
 * A visit (runBuyer), step by step:
 *   1. Browse   view → click if dice.browse < curiosity, else leave (just_browsing)
 *   2. Doubt    their need not answered by the name and description → maybe ask (nobody replies), then decide
 *               without the answer: carry on if dice.tolerate < doubtTolerance, else leave (unclear:<need>)
 *   3. Choose   the best basket within budget (one item, several, or a set covering them); none worth it → leave;
 *               wanted several but can afford one → maybe ask for a bundle price
 *   4. Buy      add_to_cart → buy if dice.checkout < checkoutRate, else leave (cart_abandoned)
 * What a buyer reads and how "answered" is decided: logic/needs.ts.
 */
import type { Arm, Product, ShopEventInput, StoreView } from '../../contracts/index.js';
import buyerTypes from '../config/buyer-types.json' with { type: 'json' };
import wishes from '../config/wishes.json' with { type: 'json' };
import { keywordJudge, Need, needsOf, PageJudge, questionText } from './needs.js';
import { prng } from './prng.js';

type Range = [number, number];
interface BuyerTypeConfig {
  share: number; curiosity: Range; wantsTwo: number; budgetFactor?: Range; fixedBudget?: Range;
  valueMarkup: Range; askPropensity: Range; doubtTolerance: Range; checkoutRate: Range; bundleBonus: Range;
  partialValue?: Range; // what part of what they want is worth to them, per item (1 = full value; default)
}
export const BUYER_TYPES = buyerTypes.types as unknown as Record<string, BuyerTypeConfig>;

/** Items some shoppers want together whether or not the shop sells them as a set (mock demand, config/wishes.json). */
export interface WishGroup { items: string[]; weight: number }
export const WISHES = wishes.groups as WishGroup[];

export interface Want { productId: string; price: number } // price of that item at the grade they want

export interface Buyer {
  id: string;
  pairId?: string; // twins share a pairId and the same preferences and random draws; one goes to each arm
  type: string;
  landing: string; // product id they land on
  wants: Want[]; // items they want, e.g. leggings + 2 pairs of socks
  curiosity: number;
  budget: number;
  valueMarkup: number;
  bundleBonus: number;
  askPropensity: number;
  doubtTolerance: number; // need unanswered (asked or not): carry on without the answer if dice.tolerate < this
  checkoutRate: number;
  need?: Need; // what they must know before buying (from the landing product's attributes); none = no doubts
  partialValue?: number; // a basket with only part of what they want: each item is worth this share of its value (default 1)
}

/** A per-buyer random stream: seed and buyer id → the same draws in every arm. */
export function buyerRng(seed: number, buyerId: string): () => number {
  let h = seed >>> 0;
  for (const ch of buyerId) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
  return prng(h);
}

const between = (r: () => number, [lo, hi]: Range) => lo + (hi - lo) * r();
const pick = <T>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length)];

function pickType(r: () => number, types: Record<string, BuyerTypeConfig>): string {
  const entries = Object.entries(types);
  let x = r() * entries.reduce((s, [, t]) => s + t.share, 0);
  for (const [name, t] of entries) if ((x -= t.share) <= 0) return name;
  return entries[0][0];
}

/**
 * Draw `n` buyers from the store's single items. Bundles are never "wanted" directly: buyers want items.
 * `product` sends every buyer to one product page (like campaign traffic); it must be a single item.
 */
export function makeBuyers(
  view: StoreView, n: number, seed: number,
  opts: { product?: string; types?: Record<string, BuyerTypeConfig>; wishes?: WishGroup[] } = {},
): Buyer[] {
  const types = opts.types ?? BUYER_TYPES;
  const singles = view.products.filter((p) => !p.components);
  const focus = opts.product ? singles.find((p) => p.id === opts.product) : undefined;
  if (opts.product && !focus) throw new Error(`--product ${opts.product} is not a single item in this store`);
  return Array.from({ length: n }, (_, i) => {
    const id = `buyer_${String(i + 1).padStart(4, '0')}`;
    const r = buyerRng(seed, id);
    const w = buyerRng(seed, `${id}:wish`); // own stream: wish choice and partial value don't move the draws below
    const type = pickType(r, types);
    const t = types[type];
    const first = focus ?? pick(r, singles);
    // several-item wishes: the contents of a set the shop sells (e.g. leggings + 2 pairs of socks, the "A + B" case),
    // or a group from config/wishes.json that shoppers want whether or not a set exists (e.g. leggings + crew socks)
    const set = view.products.find((p) => p.components?.slots.some((s) => s.product_id === first.id));
    const groups: { wants: Want[]; weight: number }[] = [
      ...(set ? [{ weight: 1, wants: set.components!.slots.map((s) => ({ productId: s.product_id, price: unitPrice(view, s.product_id, s.grade) })) }] : []),
      ...(opts.wishes ?? WISHES)
        .filter((g) => g.items.includes(first.id) && g.items.every((x) => singles.some((p) => p.id === x)))
        .map((g) => ({ weight: g.weight, wants: g.items.map((x) => ({ productId: x, price: unitPrice(view, x) })) })),
    ];
    const wantsMore = groups.length > 0 && r() < t.wantsTwo;
    const wants: Want[] = wantsMore ? pickWeighted(w, groups).wants : [{ productId: first.id, price: first.base_price }];
    const listPrice = wants.reduce((s, w) => s + w.price, 0);
    const needs = needsOf(first);
    // drawn in this fixed order; a removed trait keeps its draw, so the same seed still gives the same people
    const curiosity = between(r, t.curiosity);
    const budget = Math.round(t.fixedBudget ? between(r, t.fixedBudget) : listPrice * between(r, t.budgetFactor ?? [1, 1.5]));
    const valueMarkup = between(r, t.valueMarkup);
    const bundleBonus = between(r, t.bundleBonus);
    const askPropensity = between(r, t.askPropensity);
    const doubtTolerance = between(r, t.doubtTolerance);
    r(); // was waitPatience (removed: nobody replies to questions, so there is nothing to wait for)
    const checkoutRate = between(r, t.checkoutRate);
    const need = needs.length ? pick(r, needs) : undefined; // drawn last, so the draws above don't move
    return {
      id, type, landing: first.id, wants, curiosity, budget, valueMarkup, bundleBonus, askPropensity, doubtTolerance,
      checkoutRate, need, partialValue: t.partialValue ? between(w, t.partialValue) : 1,
    };
  });
}

function pickWeighted<T extends { weight: number }>(r: () => number, xs: T[]): T {
  let x = r() * xs.reduce((s, g) => s + g.weight, 0);
  for (const g of xs) if ((x -= g.weight) <= 0) return g;
  return xs[xs.length - 1];
}

export interface Basket { productIds: string[]; price: number; utility: number; label: string; whole: boolean }

/** A set's slots, each with the items that can fill it: its own, plus the swaps its page offers (a `slots` option group). */
function slotChoices(set: Product, view: StoreView): { productId: string; surcharge: number }[][] {
  const swaps = set.page.option_groups.filter((g) => g.type === 'slots').flatMap((g) => g.slots ?? []);
  const isItem = (id: string) => view.products.some((p) => p.id === id && !p.components); // a swap value names an item by id
  return set.components!.slots.map((s) => [
    { productId: s.product_id, surcharge: 0 },
    ...(swaps.find((x) => x.slot === s.slot)?.values ?? [])
      .filter((v) => v.id !== s.product_id && isItem(v.id))
      .map((v) => ({ productId: v.id, surcharge: v.surcharge ?? 0 })),
  ]);
}

/** The cheapest way to fill the set's slots with every wanted item (extra slots stay as they are), or null. */
function coverCost(wants: Want[], slots: { productId: string; surcharge: number }[][], used = new Set<number>()): number | null {
  if (!wants.length) return 0;
  const [w, ...rest] = wants;
  let best: number | null = null;
  slots.forEach((choices, i) => {
    const c = used.has(i) ? undefined : choices.find((x) => x.productId === w.productId);
    if (!c) return;
    const restCost = coverCost(rest, slots, new Set([...used, i]));
    if (restCost !== null && (best === null || c.surcharge + restCost < best)) best = c.surcharge + restCost;
  });
  return best;
}

/**
 * Every basket that gives the buyer some of what they want, scored as
 *   U = Σ value(wanted items covered) − price + bundleBonus (if a set)       valid only if price ≤ budget
 * where an item's value is its price × (1 + valueMarkup), × partialValue when the basket lacks some of what they want.
 * A set covers what they want if each wanted item fills one of its slots, as it comes or by a swap the page offers
 * (at the swap's surcharge).
 */
export function basketOptions(buyer: Buyer, view: StoreView): Basket[] {
  const value = (w: Want, whole: boolean) => w.price * (1 + buyer.valueMarkup) * (whole ? 1 : buyer.partialValue ?? 1);
  const out: Basket[] = [];
  const add = (productIds: string[], covered: Want[], price: number, label: string, bonus = 0) => {
    if (price > buyer.budget) return;
    const whole = covered.length === buyer.wants.length;
    out.push({ productIds, price, label, whole, utility: covered.reduce((s, w) => s + value(w, whole), 0) - price + bonus });
  };
  // one distinct item at a time (e.g. leggings only), with as many units as they want of it
  for (const id of new Set(buyer.wants.map((w) => w.productId))) {
    const ws = buyer.wants.filter((w) => w.productId === id);
    add(ws.map((w) => w.productId), ws, ws.reduce((s, w) => s + w.price, 0), `${id} only`);
  }
  if (new Set(buyer.wants.map((w) => w.productId)).size > 1) {
    add(buyer.wants.map((w) => w.productId), buyer.wants, buyer.wants.reduce((s, w) => s + w.price, 0), 'all separately');
  }
  // a set on this arm's page that holds everything they want, as it comes or with swaps
  for (const p of view.products) {
    if (!p.components || buyer.wants.length < 2) continue;
    const surcharge = coverCost(buyer.wants, slotChoices(p, view));
    if (surcharge === null) continue;
    add([p.id], buyer.wants, Math.round((p.base_price + surcharge) * 100) / 100, `set ${p.id}${surcharge ? ' with swaps' : ''}`, buyer.bundleBonus);
  }
  return out.sort((a, b) => b.utility - a.utility);
}

/** Price of one item at a grade (W01 Warm = RM49), else its base price. */
function unitPrice(view: StoreView, productId: string, grade?: string): number {
  const p = view.products.find((x) => x.id === productId);
  const grades = p?.attributes.grade_prices as Record<string, number> | undefined;
  return (grade && grades?.[grade]) || p?.base_price || 0;
}

export interface RunOptions {
  seed: number;
  experimentId: string | null;
  arm: Arm | null;
  startAt?: Date;
  /** Does the page answer a need? Default: keyword rules on the name and description. The simulate script passes the model's verdicts. */
  judge?: PageJudge;
}

/** Each buyer twice, sharing a pairId: the twin has the same preferences and the same random draws. */
export function withTwins(buyers: Buyer[]): Buyer[] {
  return buyers.flatMap((b) => [{ ...b, pairId: b.id }, { ...b, id: `${b.id}_twin`, pairId: b.id }]);
}

/**
 * The dice for one visit, one per decision, each in [0, 1). All are thrown up front in this fixed order, whether or
 * not the visit reaches that decision: drawing only on the branches taken would shift every later die whenever the
 * twins' pages differ (an arm-A twin who asks would use the arm-B twin's checkout die for something else).
 * Only add new dice at the end, so existing ones keep their values.
 */
export interface VisitDice {
  browse: number; // click if < curiosity
  ask: number; // need unanswered: ask if < askPropensity
  wait: number; // unused since replies don't exist (was: wait for a reply); still thrown so the later dice keep their values
  tolerate: number; // need unanswered, asked or not: carry on without the answer if < doubtTolerance
  askBundle: number; // wants several, can afford one: ask for a bundle price if < askPropensity
  checkout: number; // cart → buy if < checkoutRate
  phrasing: number; // which wording they use for their question (logic/needs.ts QUESTIONS)
}

export function rollVisit(seed: number, buyer: Buyer): VisitDice {
  const r = buyerRng(seed, `${buyer.pairId ?? buyer.id}:session`); // twins throw the same dice
  return { browse: r(), ask: r(), wait: r(), tolerate: r(), askBundle: r(), checkout: r(), phrasing: r() };
}

/** One buyer's session against one arm's store → events. Pure and deterministic. */
export function runBuyer(buyer: Buyer, view: StoreView, opts: RunOptions): ShopEventInput[] {
  const dice = rollVisit(opts.seed, buyer);
  const sessionId = `${opts.experimentId ?? 'live'}_${opts.arm ?? 'L'}_${buyer.id}`;
  const t0 = (opts.startAt ?? new Date()).getTime() + Number(/(\d+)(?:_twin)?$/.exec(buyer.id)?.[1] ?? 0) * 1000;
  const events: ShopEventInput[] = [];
  let n = 0;
  const emit = (type: ShopEventInput['type'], productId: string | null, extra: Partial<ShopEventInput> = {}) =>
    events.push({
      id: `${sessionId}_${n}`, sessionId, personaId: buyer.type, buyerId: buyer.id, pairId: buyer.pairId, buyerType: buyer.type,
      experimentId: opts.experimentId, arm: opts.arm, type, productId, value: 0,
      at: new Date(t0 + n++ * 200).toISOString(), source: 'simulator', ...extra,
    });

  const leave = (productId: string | null, reason: string) => (emit('leave', productId, { reason }), events);
  const landing = view.products.find((p) => p.id === buyer.landing);

  // 1. Browse: they see the product; curious ones click through
  emit('view', buyer.landing);
  if (dice.browse >= buyer.curiosity) return leave(buyer.landing, 'just_browsing');
  emit('click', buyer.landing);

  // 2. Doubt: their need isn't answered by the name and description → maybe ask, then decide without the answer.
  // Nobody replies to questions (there is no reply bot), so asking doesn't help: askers and non-askers alike carry on
  // only if they tolerate not knowing, else leave.
  const judge = opts.judge ?? keywordJudge;
  if (buyer.need && landing && !judge(landing, buyer.need)) {
    const reason = `unclear:${buyer.need}`;
    if (dice.ask < buyer.askPropensity) emit('ask', buyer.landing, { reason, text: questionText(buyer.need, landing.name, dice.phrasing) });
    if (dice.tolerate >= buyer.doubtTolerance) return leave(buyer.landing, reason);
  }

  // 3. Choose: the best basket that fits the budget
  const best = basketOptions(buyer, view)[0];
  // wanted several items but nothing affordable gets them all (no set fits): ask about a bundle price, then decide
  const wantsSeveral = new Set(buyer.wants.map((w) => w.productId)).size > 1;
  if (wantsSeveral && !(best?.whole && best.utility > 0) && dice.askBundle < buyer.askPropensity) {
    const names = [...new Set(buyer.wants.map((w) => view.products.find((p) => p.id === w.productId)?.name ?? w.productId))];
    emit('ask', buyer.landing, { reason: 'unclear:bundle_offer', text: `Is there a bundle price if I buy ${names.join(' together with ')}?` });
  }
  if (!best || best.utility <= 0) return leave(buyer.landing, best ? 'not_worth_it' : 'over_budget');

  // 4. Buy: into the cart, then check out or abandon
  const unit = best.price / best.productIds.length; // a set is one line; separate items share the basket price
  const seen = new Set([buyer.landing]);
  for (const id of best.productIds) {
    if (!seen.has(id)) emit('view', id), seen.add(id);
    emit('add_to_cart', id, { reason: best.label });
  }
  if (dice.checkout >= buyer.checkoutRate) return leave(null, 'cart_abandoned');
  for (const id of best.productIds) {
    const w = buyer.wants.find((x) => x.productId === id);
    emit('buy', id, { value: Math.round((best.label.startsWith('set') ? best.price : (w?.price ?? unit)) * 100) / 100, reason: best.label });
  }
  return events;
}

export function simulateBuyers(view: StoreView, buyers: Buyer[], opts: RunOptions): ShopEventInput[] {
  return buyers.flatMap((b) => runBuyer(b, view, opts));
}
