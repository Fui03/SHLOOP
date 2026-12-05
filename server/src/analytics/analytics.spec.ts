import events from '../contracts/fixtures/shop-events.json' with { type: 'json' };
import type { ShopEvent } from '../contracts/index.js';
import { decide } from './logic/decide.js';
import { betaAboveHalf, compareArms, pairedConversion, summarize } from './logic/metrics.js';
import { mcnemarExact } from './logic/stats.js';

describe('analytics logic', () => {
  const all = events as ShopEvent[];

  it('summarises one arm', () => {
    const b = summarize(all.filter((e) => e.arm === 'B'), 'B');
    expect(b).toMatchObject({ sessions: 1, views: 1, clicks: 1, addToCarts: 1, buys: 1, revenue: 89, cvr: 1 });
  });

  it('promotes only when the evidence is strong', () => {
    const mk = (arm: 'A' | 'B', n: number, buyers: number): ShopEvent[] =>
      Array.from({ length: n }, (_, i) => [
        { id: `${arm}${i}v`, sessionId: `${arm}${i}`, personaId: 'p', experimentId: 'e', arm, type: 'view' as const, productId: 'B01', value: 0, at: '' },
        ...(i < buyers ? [{ id: `${arm}${i}b`, sessionId: `${arm}${i}`, personaId: 'p', experimentId: 'e', arm, type: 'buy' as const, productId: 'B01', value: 89, at: '' }] : []),
      ]).flat();
    expect(decide(compareArms(mk('A', 300, 30), mk('B', 300, 60)), undefined).outcome).toBe('promote');
    expect(decide(compareArms(mk('A', 300, 30), mk('B', 300, 31)), undefined).outcome).toBe('hold');
    expect(decide(compareArms(mk('A', 300, 60), mk('B', 300, 30)), undefined).outcome).toBe('demote');
  });

  it('compares twins pair by pair and decides on them', () => {
    const ev = (pairId: string, arm: 'A' | 'B', bought: boolean): ShopEvent[] => [
      { id: `${pairId}${arm}v`, sessionId: `${pairId}${arm}`, buyerId: `${pairId}${arm}`, pairId, personaId: 'p', experimentId: 'e', arm, type: 'view', productId: 'W04', value: 0, at: '' },
      { id: `${pairId}${arm}e`, sessionId: `${pairId}${arm}`, buyerId: `${pairId}${arm}`, pairId, personaId: 'p', experimentId: 'e', arm,
        type: bought ? 'buy' : 'leave', productId: 'W04', value: bought ? 49 : 0, at: '' },
    ];
    // 40 pairs: 30 behave the same in both arms, 9 buy only with B, 1 only with A
    const a: ShopEvent[] = [];
    const b: ShopEvent[] = [];
    for (let i = 0; i < 40; i++) {
      const id = `t${i}`;
      const [inA, inB] = i < 20 ? [false, false] : i < 30 ? [true, true] : i < 39 ? [false, true] : [true, false];
      a.push(...ev(id, 'A', inA));
      b.push(...ev(id, 'B', inB));
    }
    expect(pairedConversion(a, b)).toMatchObject({ pairs: 40, bOnly: 9, aOnly: 1, both: 10, neither: 20 });
    const c = compareArms(a, b);
    expect(c.pBetter).toBeGreaterThan(0.99); // the twins see the effect clearly…
    expect(c.pBetterUnpaired!).toBeLessThan(c.pBetter); // …the independent arms less so
    expect(decide(c, undefined).outcome).toBe('promote');
  });

  it('P(Beta(a, b) > 0.5) is exact for small cases', () => {
    expect(betaAboveHalf(1, 1)).toBeCloseTo(0.5, 10);
    expect(betaAboveHalf(2, 1)).toBeCloseTo(0.75, 10); // Beta(2,1): P(X > 0.5) = 1 − 0.25
    expect(betaAboveHalf(1, 2)).toBeCloseTo(0.25, 10);
  });

  it('McNemar exact p-value on twin pairs', () => {
    expect(mcnemarExact(8, 0)).toBeCloseTo(2 / 256, 10); // all 8 split pairs went to B
    expect(mcnemarExact(9, 1)).toBeCloseTo((2 * 11) / 1024, 10);
    expect(mcnemarExact(0, 0)).toBe(1);
  });

  describe('per kind of test', () => {
    // one shopper per spec: views W04, maybe asks, then buys (value) or leaves
    type Spec = { buy?: number; ask?: { productId?: string; reason?: string } };
    const arm = (a: 'A' | 'B', ...groups: [number, Spec][]): ShopEvent[] =>
      groups.flatMap(([n, s]) => Array<Spec>(n).fill(s)).flatMap((s, i) => {
        const sessionId = `${a}${i}`;
        const base = { sessionId, personaId: 'p', experimentId: 'e', arm: a, productId: 'W04', value: 0, at: '' };
        return [
          { ...base, id: `${sessionId}v`, type: 'view' as const },
          ...(s.ask ? [{ ...base, id: `${sessionId}q`, type: 'ask' as const, productId: s.ask.productId ?? 'W04', reason: s.ask.reason }] : []),
          s.buy ? { ...base, id: `${sessionId}b`, type: 'buy' as const, value: s.buy } : { ...base, id: `${sessionId}l`, type: 'leave' as const },
        ];
      });
    const clarity = { kind: 'clarity' as const, targets: ['W04'] };

    it('clarity: promotes when fewer shoppers ask about the product, counting only relevant questions', () => {
      const bundleAsk = { ask: { reason: 'unclear:bundle_offer' } }; // a description can't answer these
      const otherProduct = { ask: { productId: 'W09' } };
      const a = arm('A', [40, { ask: {} }], [20, bundleAsk], [30, { buy: 49 }], [210, {}]);
      const b = arm('B', [5, { ask: {} }], [20, bundleAsk], [30, otherProduct], [35, { buy: 49 }], [210, {}]);
      const c = compareArms(a, b, clarity);
      expect(c).toMatchObject({ kind: 'clarity', primary: 'question_rate' });
      expect(c.tests!.question_rate).toMatchObject({ a: 40 / 300, b: 5 / 300, method: 'two_proportion_z' });
      const d = decide(c, undefined, { look: 1, looks: 2 });
      expect(d.outcome).toBe('promote');
      expect(d.reasons[0]).toMatch(/^Shoppers asking about the product A 13\.3% → B 1\.7%: p = .* < 0\.025/);
    });

    it('clarity: fewer questions is not a win if shoppers just leave instead (conversion guardrail)', () => {
      const a = arm('A', [60, { ask: {} }], [60, { buy: 49 }], [180, {}]);
      const b = arm('B', [10, { ask: {} }], [35, { buy: 49 }], [255, {}]);
      const d = decide(compareArms(a, b, clarity), undefined, { looks: 2 });
      expect(d.outcome).toBe('demote');
      expect(d.guardrails!.find((g) => g.metric === 'cvr')).toMatchObject({ breached: true });
      expect(d.reasons[0]).toMatch(/^Guardrail: conversion/);
    });

    it('clarity: nobody asks in either arm → no evidence → hold', () => {
      const a = arm('A', [30, { buy: 49 }], [270, {}]);
      const b = arm('B', [31, { buy: 49 }], [269, {}]);
      const c = compareArms(a, b, clarity);
      expect(c.tests!.question_rate!.pValue).toBeNull();
      expect(decide(c, undefined, { looks: 2 }).outcome).toBe('hold');
    });

    it('conversion: more buyers but a bundle so cheap that revenue per shopper falls → demote', () => {
      const a = arm('A', [30, { buy: 100 }], [270, {}]);
      const b = arm('B', [60, { buy: 30 }], [240, {}]);
      const c = compareArms(a, b, { kind: 'conversion', targets: ['*'] });
      expect(c.tests!.cvr!.pValue!).toBeLessThan(0.001); // conversion clearly up…
      const d = decide(c, undefined, { looks: 2 });
      expect(d.outcome).toBe('demote'); // …but it gives margin away
      expect(d.guardrails!.find((g) => g.metric === 'revenue_per_session')).toMatchObject({ breached: true });
    });

    it('conversion: p-value must beat alpha split across the looks', () => {
      const a = arm('A', [30, { buy: 49 }], [270, {}]);
      const b = arm('B', [48, { buy: 49 }], [252, {}]);
      const c = compareArms(a, b, { kind: 'conversion' });
      expect(c.tests!.cvr!.pValue!).toBeGreaterThan(0.025);
      expect(c.tests!.cvr!.pValue!).toBeLessThan(0.05);
      expect(decide(c, undefined, { looks: 1 }).outcome).toBe('promote'); // one look: 0.05
      expect(decide(c, undefined, { looks: 2 })).toMatchObject({ outcome: 'hold', alpha: 0.025 }); // two looks: 0.025 each
      expect(decide(c, { alpha: 0.1 }, { looks: 2 }).outcome).toBe('promote'); // the shop can loosen it
    });

    describe('demotes only on a significant p-value, like it promotes', () => {
      it('twins: B worse in 2 pairs, A in none (McNemar p = 0.5) → hold, not demote', () => {
        const pair = (i: number, arm: 'A' | 'B', asks: boolean): ShopEvent[] => {
          const base = { sessionId: `${arm}${i}`, buyerId: `${arm}${i}`, pairId: `p${i}`, personaId: 'p', experimentId: 'e', arm, productId: 'W04', value: 0, at: '' };
          return [
            { ...base, id: `${arm}${i}v`, type: 'view' },
            ...(asks ? [{ ...base, id: `${arm}${i}q`, type: 'ask' as const }] : []),
            { ...base, id: `${arm}${i}l`, type: 'leave' },
          ];
        };
        const a = Array.from({ length: 100 }, (_, i) => pair(i, 'A', i < 3)).flat();
        const b = Array.from({ length: 100 }, (_, i) => pair(i, 'B', i < 5)).flat();
        const c = compareArms(a, b, clarity);
        expect(c.tests!.question_rate).toMatchObject({ method: 'mcnemar_exact', pValue: 0.5 });
        expect(c.tests!.question_rate!.pBetter).toBeLessThan(0.2); // the old rule demoted at P(B worse) ≥ 0.8
        expect(decide(c, undefined, { look: 1, looks: 2 }).outcome).toBe('hold');
      });

      it('clarity: B makes significantly more shoppers ask → demote, with the p-value in the reason', () => {
        const a = arm('A', [5, { ask: {} }], [30, { buy: 49 }], [265, {}]);
        const b = arm('B', [40, { ask: {} }], [30, { buy: 49 }], [230, {}]);
        const d = decide(compareArms(a, b, clarity), undefined, { looks: 2 });
        expect(d.outcome).toBe('demote');
        expect(d.reasons[0]).toMatch(/^Shoppers asking about the product A 1\.7% → B 13\.3%: B worse, p = .* < 0\.025/);
      });

      it('clarity: a small, noisy drop in conversion does not breach the guardrail', () => {
        // 100 per arm, CVR 20% → 15%: worse by 5 points, but well within noise (old rule: P(worse by > 2 points) ≈ 0.7–0.8)
        const a = arm('A', [10, { ask: {} }], [20, { buy: 49 }], [70, {}]);
        const b = arm('B', [9, { ask: {} }], [15, { buy: 49 }], [76, {}]);
        const d = decide(compareArms(a, b, clarity), undefined, { looks: 2 });
        expect(d.guardrails!.find((g) => g.metric === 'cvr')).toMatchObject({ breached: false });
        expect(d.outcome).toBe('hold');
      });
    });
  });
});
