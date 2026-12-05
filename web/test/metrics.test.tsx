import type { Product, ShopEvent } from '@contracts/index.js';
import { change, revenueByDay, splitPeriods, summarize } from '@/lib/metrics';
import { combinations, describePatch } from '@/lib/insights';
import { demoEvents } from '@/lib/demo/events';
import { DEMO_PRODUCTS } from '@/lib/demo/catalog';
import { DEMO_PROPOSALS } from '@/lib/demo/insights';

const products = [{ id: 'B01', base_price: 89 }, { id: 'W06', base_price: 15 }] as Product[];
let n = 0;
const ev = (type: ShopEvent['type'], productId: string | null, at: string, value = 0): ShopEvent =>
  ({ id: `e${++n}`, sessionId: 's', personaId: 'p', experimentId: null, arm: null, type, productId, value, at });

describe('metrics', () => {
  const events = [
    ev('view', 'B01', '2026-11-01T10:00:00+08:00'),
    ev('click', 'B01', '2026-11-01T10:00:05+08:00'),
    ev('buy', 'B01', '2026-11-01T10:01:00+08:00', 1), // value on the event is ignored: catalog price wins
    ev('view', 'W06', '2026-11-02T23:59:00+08:00'),
    ev('view', 'W06', '2026-11-02T09:00:00+08:00'),
    ev('click', 'W06', '2026-11-02T09:00:10+08:00'),
    ev('buy', 'W06', '2026-11-02T09:02:00+08:00'),
    ev('buy', 'X99', '2026-11-02T09:03:00+08:00', 12.5), // not in the catalog: falls back to the event value
  ];

  it('revenue = catalog price of each buy; CVR = buys ÷ views; CTR = clicks ÷ views', () => {
    const s = summarize(events, products);
    expect(s.revenue).toBe(116.5);
    expect(s.buys).toBe(3);
    expect(s.conversionRate).toBe(1);
    expect(s.ctr).toBeCloseTo(2 / 3);
    expect(s.aov).toBeCloseTo(38.83);
  });

  it('groups revenue by the local day of the event', () => {
    expect(revenueByDay(events, products)).toEqual([
      { date: '2026-11-01', revenue: 89, orders: 1 },
      { date: '2026-11-02', revenue: 27.5, orders: 2 },
    ]);
  });

  it('returns zero rates, not NaN, with no views', () => {
    const s = summarize([], products);
    expect(s.conversionRate).toBe(0);
    expect(s.ctr).toBe(0);
    expect(change(5, 0)).toBeNull();
  });

  it('splits the latest N days from the N before', () => {
    const { current, previous, from, to } = splitPeriods(events, 1);
    expect([from, to]).toEqual(['2026-11-02', '2026-11-02']);
    expect(current).toHaveLength(5);
    expect(previous).toHaveLength(3);
  });

  it('demo events are deterministic and cover 60 days', () => {
    const a = demoEvents();
    expect(a).toEqual(demoEvents());
    expect(revenueByDay(a, DEMO_PRODUCTS)).toHaveLength(60);
    expect(a.every((e) => e.type !== 'buy' || e.value === DEMO_PRODUCTS.find((x) => x.id === e.productId)?.base_price)).toBe(true);
  });
});

describe('insights', () => {
  it('counts unordered colour combinations', () => {
    expect(combinations(3, 2)).toBe(6);
    expect(combinations(1, 2)).toBe(1);
  });

  it('describes a bundle colour option in plain words', () => {
    const text = describePatch(DEMO_PROPOSALS[0].proposal.patches[0], DEMO_PRODUCTS);
    expect(text).toContain('Thermal Duo');
    expect(text).toContain('6 combinations');
  });
});

describe('questions', () => {
  it('reads tagged messages from the event log and keeps the demo counts consistent', async () => {
    const { questionsFromLog, byTopic, topicCounts } = await import('@/lib/questions');
    const { demoQuestionLog, DEMO_QUESTIONS } = await import('@/lib/demo/questions');
    const qs = questionsFromLog([...demoQuestionLog(), { seq: 0, at: '', name: 'store.version.created', payload: {} } as never]);
    expect(qs).toHaveLength(DEMO_QUESTIONS.length);
    const b01 = qs.filter((q) => q.productId === 'B01');
    expect(byTopic(b01).map((g) => g.topic)).toEqual(['bundle_swap', 'product_name_misleading']);
    // a follow-up from the same buyer is a question but not a new buyer
    expect(topicCounts(qs).find((t) => t.productId === 'B01' && t.topic === 'bundle_swap')?.customers).toBe(14);
  });
});

describe('experiments', () => {
  it('lists both bundle versions item by item and marks what changed', async () => {
    const { versionsOf, scorecard } = await import('@/lib/experiments');
    const { DEMO_EXPERIMENTS, demoExperimentEvents } = await import('@/lib/demo/experiments');
    const socks = DEMO_EXPERIMENTS[0];
    const v = versionsOf(socks, DEMO_PRODUCTS);
    expect(v.productId).toBe('B02');
    expect(v.a.filter((l) => l.changed).map((l) => l.text)).toEqual(['Thermal Crew Socks (1 pair) · grey']);
    expect(v.b.filter((l) => l.changed).map((l) => l.text)).toEqual(['Thermal Crew Socks (1 pair) · white']);

    // running: per-arm numbers come from the events, revenue at the bundle's catalog price
    const card = scorecard(socks, demoExperimentEvents(socks.id), DEMO_PRODUCTS)!;
    expect(card.interim).toBe(true);
    expect(card.a.sessions).toBe(184);
    expect(card.a.revenue).toBe(card.a.buys * 69);
    expect(card.pBetter).toBeGreaterThan(0);
    expect(card.pBetter).toBeLessThan(1);
  });
});
