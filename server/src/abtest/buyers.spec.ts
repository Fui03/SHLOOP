import catalog from '../../../data/packs/winter/catalog.json' with { type: 'json' };
import type { Product, StoreView } from '../contracts/index.js';
import { Buyer, basketOptions, makeBuyers, runBuyer, withTwins } from './logic/buyers.js';

const products = catalog.products as unknown as Product[];
const view = (ids?: string[]): StoreView => ({
  versionId: 'v0',
  store: { id: 'winter', name: 'Kabus', currency: 'MYR' },
  products: ids ? products.filter((p) => ids.includes(p.id)) : products,
  policies: [],
  storePage: { faq: [], info_blocks: [] },
});

// The "A + B" case: leggings (RM49) + 2 pairs of ankle socks (RM15 each) = RM79 separately; the Legs Warm Set B02 is RM69.
const budgetBuyer: Buyer = {
  id: 'buyer_0001', type: 'budget_buyer', landing: 'W04',
  wants: [{ productId: 'W04', price: 49 }, { productId: 'W06', price: 15 }, { productId: 'W06', price: 15 }],
  curiosity: 1, budget: 70, valueMarkup: 0.2, bundleBonus: 3,
  askPropensity: 0, doubtTolerance: 1, checkoutRate: 1,
};

describe('buyer basket choice', () => {
  it('with RM70 and no set on the page, buys only the leggings', () => {
    const best = basketOptions(budgetBuyer, view(['W04', 'W06']))[0];
    expect(best.label).toBe('W04 only');
    expect(best.price).toBe(49);
  });

  it('with the RM69 set on the page, buys both as the set', () => {
    const best = basketOptions(budgetBuyer, view(['W04', 'W06', 'B02']))[0];
    expect(best.label).toBe('set B02');
    expect(best.price).toBe(69);
  });

  // leggings + 2 pairs of CREW socks: RM83 separately; B02 holds ankle socks unless its page offers a swap
  const crewBuyer: Buyer = {
    ...budgetBuyer, budget: 75, partialValue: 0.5,
    wants: [{ productId: 'W04', price: 49 }, { productId: 'W07', price: 17 }, { productId: 'W07', price: 17 }],
  };
  const withSwap = (crew: number): StoreView => {
    const v = view(['W04', 'W06', 'W07', 'B02']);
    const slot = (s: string) => ({ slot: s, default: 'W06', values: [{ id: 'W06', surcharge: 0 }, { id: 'W07', surcharge: crew }] });
    v.products = v.products.map((p) => (p.id !== 'B02' ? p : {
      ...p, page: { ...p.page, option_groups: [...p.page.option_groups, { id: 'socks', label: 'Socks', type: 'slots' as const, required: false, slots: [slot('socks_1'), slot('socks_2')] }] },
    }));
    return v;
  };

  it('a set covers what they want only through a swap its page offers, at the swap price', () => {
    expect(basketOptions(crewBuyer, view(['W04', 'W06', 'W07', 'B02'])).some((b) => b.label.startsWith('set'))).toBe(false);
    expect(basketOptions(crewBuyer, withSwap(2))[0]).toMatchObject({ label: 'set B02 with swaps', price: 73, whole: true });
    expect(basketOptions(crewBuyer, withSwap(0))[0]).toMatchObject({ label: 'set B02', price: 69 });
  });

  it('part of what they want is worth less to set-minded buyers: without a set they may leave', () => {
    const noSet = basketOptions(crewBuyer, view(['W04', 'W06', 'W07', 'B02']));
    expect(noSet.every((b) => !b.whole && b.utility < 0)).toBe(true); // W04 only, W07 only: not worth it at half value
    expect(basketOptions({ ...crewBuyer, partialValue: 1 }, view(['W04', 'W07']))[0].utility).toBeGreaterThan(0);
  });

  it('wishes the shop sells no set for come from config/wishes.json', () => {
    const v = view();
    const wishes = makeBuyers(v, 300, 5, { product: 'W05', wishes: [{ items: ['W05', 'W07', 'W07'], weight: 1 }] })
      .filter((b) => b.wants.length > 1).map((b) => b.wants.map((w) => w.productId).join('+'));
    expect(wishes.length).toBeGreaterThan(0);
    expect(new Set(wishes)).toEqual(new Set(['W05+W07+W07']));
  });

  it('turns the choice into events ending in a buy', () => {
    const events = runBuyer(budgetBuyer, view(['W04', 'W06', 'B02']), { seed: 1, experimentId: 'exp_t', arm: 'B' });
    expect(events.map((e) => e.type)).toEqual(['view', 'click', 'view', 'add_to_cart', 'buy']);
    expect(events.at(-1)).toMatchObject({ productId: 'B02', value: 69, buyerId: 'buyer_0001' });
  });
});

describe('buyers are independent and repeatable', () => {
  it('the same seed gives the same buyers', () => {
    expect(makeBuyers(view(), 50, 7)).toEqual(makeBuyers(view(), 50, 7));
  });

  it('twins share preferences and draws; on the same page they do exactly the same thing', () => {
    const [one, two] = withTwins(makeBuyers(view(), 1, 7));
    expect(two.id).toBe(`${one.id}_twin`);
    expect(two.pairId).toBe(one.pairId);
    const strip = (es: ReturnType<typeof runBuyer>) => es.map((e) => [e.type, e.productId, e.reason]);
    expect(strip(runBuyer(one, view(), { seed: 7, experimentId: 'e', arm: 'A' }))).toEqual(strip(runBuyer(two, view(), { seed: 7, experimentId: 'e', arm: 'B' })));
  });

  it('twins keep the same dice even when their pages differ: asking in A does not shift the checkout die', () => {
    const v = view();
    const differ = { cart: 0, checkout: 0 };
    for (const b of withTwins(makeBuyers(v, 1000, 42, { product: 'W04' })).filter((x) => x.id.endsWith('_twin'))) {
      const a = runBuyer(b, v, { seed: 42, experimentId: 'e', arm: 'A', judge: () => false }); // A never answers
      const bb = runBuyer(b, v, { seed: 42, experimentId: 'e', arm: 'B', judge: () => true }); // B always answers
      const has = (es: typeof a, t: string) => es.some((e) => e.type === t);
      if (!has(a, 'add_to_cart') || !has(bb, 'add_to_cart')) continue;
      differ.cart++;
      if (has(a, 'buy') !== has(bb, 'buy')) differ.checkout++;
    }
    expect(differ.cart).toBeGreaterThan(50);
    expect(differ.checkout).toBe(0); // was 35% of these pairs before the dice were thrown up front
  });

  it('can send every buyer to one product page', () => {
    expect(new Set(makeBuyers(view(), 40, 3, { product: 'W04' }).map((b) => b.landing))).toEqual(new Set(['W04']));
    expect(() => makeBuyers(view(), 1, 3, { product: 'B02' })).toThrow(/not a single item/);
  });

  it('a buyer behaves the same in both arms when the arms show the same page', () => {
    const [b] = makeBuyers(view(), 1, 7);
    const strip = (es: ReturnType<typeof runBuyer>) => es.map((e) => [e.type, e.productId]);
    expect(strip(runBuyer(b, view(), { seed: 7, experimentId: 'e', arm: 'A' }))).toEqual(strip(runBuyer(b, view(), { seed: 7, experimentId: 'e', arm: 'B' })));
  });

  it('produces a mix of behaviour: some only view, some ask, some buy', () => {
    const v = view();
    const types = makeBuyers(v, 300, 42).flatMap((b) => runBuyer(b, v, { seed: 42, experimentId: null, arm: null })).map((e) => e.type);
    for (const t of ['view', 'click', 'add_to_cart', 'buy', 'ask', 'leave']) expect(types).toContain(t);
    expect(types.filter((t) => t === 'view').length).toBeGreaterThan(types.filter((t) => t === 'click').length);
  });
});
