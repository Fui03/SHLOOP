import type { EventBus } from '../common/event-bus.service.js';
import { PackService } from '../common/pack.service.js';
import { FakeAnalyticsApi } from '../contracts/fakes.js';
import type { Decision, Proposal, ShopEvent, ShopEventStore, StoreView } from '../contracts/index.js';
import { StoreService } from '../store/store.service.js';
import { AbtestService } from './abtest.service.js';
import { audienceOf, dueForEvaluation, finishedBuyers, hashArm, inExperiment, overlaps, targetsOf, testKindOf } from './logic/live.js';

describe('live A/B rules', () => {
  it('finds the products a proposal changes', () => {
    expect(targetsOf([{ id: 'p', type: 'add_faq', target: 'product:W04', payload: {}, sourceRefs: [] }])).toEqual(['W04']);
    expect(targetsOf([{ id: 'p', type: 'add_faq', target: 'store', payload: {}, sourceRefs: [] }])).toEqual(['*']);
  });

  it('judges a content fix on questions and a bundle or option change on conversion', () => {
    const patch = (type: 'add_faq' | 'update_content' | 'add_bundle' | 'add_option_group') =>
      ({ id: 'p', type, target: 'product:W04' as const, payload: {}, sourceRefs: [] });
    expect(testKindOf([patch('add_faq'), patch('update_content')])).toBe('clarity');
    expect(testKindOf([patch('add_bundle')])).toBe('conversion');
    expect(testKindOf([patch('update_content'), patch('add_option_group')])).toBe('conversion');
  });

  it('only shoppers on a changed page take part; a store-wide change takes everyone', () => {
    expect(inExperiment(['W04'], 'W04')).toBe(true);
    expect(inExperiment(['W04'], 'B01')).toBe(false);
    expect(inExperiment(['*'], 'B01')).toBe(true);
    expect(overlaps(['W04'], ['W06'])).toBe(false);
    expect(overlaps(['*'], ['W06'])).toBe(true);
  });

  it('a test on a bundle takes shoppers who land on one of its items (arm B holds the bundle, even a new one)', () => {
    const armB = { products: [{ id: 'B05', components: { slots: [{ slot: 'w05_1', product_id: 'W05' }, { slot: 'w07_1', product_id: 'W07' }] } }] } as unknown as StoreView;
    expect(inExperiment(['B05'], 'W05', armB)).toBe(true);
    expect(inExperiment(['B05'], 'W07', armB)).toBe(true);
    expect(inExperiment(['B05'], 'W04', armB)).toBe(false);
    expect(inExperiment(['B05'], 'W05')).toBe(false); // without arm B the bundle is unknown
  });

  it("a test's audience is its pages plus the items inside a target bundle", () => {
    const armB = { products: [{ id: 'B01', components: { slots: [{ slot: 'a', product_id: 'W01' }, { slot: 'b', product_id: 'W01' }] } }] } as unknown as StoreView;
    expect(audienceOf(['B01'], armB).sort()).toEqual(['B01', 'W01']);
    expect(audienceOf(['W04'], armB)).toEqual(['W04']);
    expect(overlaps(audienceOf(['B01'], armB), ['W01'])).toBe(true); // a bundle test and a test on its item share shoppers
  });

  it('splits buyers about 50/50 and always gives a buyer the same arm', () => {
    const arms = Array.from({ length: 1000 }, (_, i) => hashArm('exp_001', `buyer_${i}`));
    const b = arms.filter((a) => a === 'B').length;
    expect(b).toBeGreaterThan(430);
    expect(b).toBeLessThan(570);
    expect(hashArm('exp_001', 'buyer_7')).toBe(hashArm('exp_001', 'buyer_7'));
  });

  it('counts a buyer once they bought or left', () => {
    const ev = (buyerId: string, arm: 'A' | 'B', type: ShopEvent['type']) =>
      ({ id: `${buyerId}${type}`, sessionId: buyerId, buyerId, personaId: 'x', experimentId: 'e', arm, type, productId: 'W04', value: 0, at: '' }) as ShopEvent;
    const done = finishedBuyers([ev('b1', 'A', 'view'), ev('b1', 'A', 'leave'), ev('b2', 'B', 'view'), ev('b3', 'B', 'buy')]);
    expect([...done.A]).toEqual(['b1']);
    expect([...done.B]).toEqual(['b3']);
  });

  it('evaluates at the threshold, again at twice the threshold, then never', () => {
    expect(dueForEvaluation({ A: 99, B: 120 }, 100, 0)).toBe(false);
    expect(dueForEvaluation({ A: 100, B: 100 }, 100, 0)).toBe(true);
    expect(dueForEvaluation({ A: 150, B: 150 }, 100, 1)).toBe(false);
    expect(dueForEvaluation({ A: 200, B: 201 }, 100, 1)).toBe(true);
    expect(dueForEvaluation({ A: 999, B: 999 }, 100, 2)).toBe(false);
  });
});

describe('A/B queue: tests that take the same shoppers run one after another', () => {
  // winter pack: B01 Thermal Duo and B03 Layer Duo both hold only W01, so W01 shoppers can be in only one of them
  const setup = () => {
    let events: ShopEvent[] = [];
    const shopEvents = { list: ({ experimentId }: { experimentId?: string }) => events.filter((e) => e.experimentId === experimentId) } as unknown as ShopEventStore;
    const analytics = new FakeAnalyticsApi();
    analytics.decide = () => ({ outcome: 'demote', reasons: ['test'] }) as Decision;
    process.env.SHLOOP_BUYERS_PER_ARM = '1';
    const ab = new AbtestService(new StoreService(new PackService()), analytics, { emit: () => {} } as unknown as EventBus, shopEvents);
    delete process.env.SHLOOP_BUYERS_PER_ARM;
    const finish = (id: string) => {
      events = [...events, ...(['A', 'B'] as const).map((arm) => ({
        id: `${id}${arm}`, sessionId: `s${arm}`, buyerId: `s${arm}`, personaId: 'x', experimentId: id, arm, type: 'leave', productId: 'W01', value: 0, at: '',
      }) as ShopEvent)];
      return ab.check(id);
    };
    return { ab, finish };
  };
  const faq = (id: string, target: `product:${string}`): Proposal => ({
    id, diagnosisId: 'd', hypothesis: '', createdAt: '', patches: [{ id: `${id}_p`, type: 'add_faq', target, payload: { id: `${id}_faq`, q: 'q', a: 'a' }, sourceRefs: [] }],
  });

  it('queues a bundle test whose items are already in a running test, and starts it when that one ends', () => {
    const { ab, finish } = setup();
    const b01 = ab.create(faq('p_b01', 'product:B01'));
    const b03 = ab.create(faq('p_b03', 'product:B03'));
    const w01 = ab.create(faq('p_w01', 'product:W01'));
    const w04 = ab.create(faq('p_w04', 'product:W04'));
    expect([b01.status, b03.status, w01.status, w04.status]).toEqual(['running', 'queued', 'queued', 'running']);
    expect(ab.assign([{ buyerId: 'x', productId: 'W01' }])[0].experimentId).toBe(b01.id);

    finish(b01.id);
    expect([b01.status, b03.status, w01.status]).toEqual(['demoted', 'running', 'queued']); // oldest first
    expect(ab.assign([{ buyerId: 'y', productId: 'W01' }])[0].experimentId).toBe(b03.id);
    finish(b03.id);
    expect(w01.status).toBe('running');
  });

  it('a new test on the same shoppers waits behind an older queued one instead of jumping the queue', () => {
    const { ab, finish } = setup();
    const b01 = ab.create(faq('p_b01', 'product:B01'));
    const b03 = ab.create(faq('p_b03', 'product:B03'));
    const b01again = ab.create(faq('p_b01_2', 'product:B01')); // e.g. the agent's next attempt once b01 ends
    finish(b01.id);
    expect([b03.status, b01again.status]).toEqual(['running', 'queued']);
  });
});
