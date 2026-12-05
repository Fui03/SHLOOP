/**
 * Demo shopper events for `npm run dev:web:fixtures`: 60 days of view → click → add_to_cart → buy, made with a
 * fixed seed so every reload (and every test) sees the same numbers. Traffic climbs towards December, like a
 * winter-travel shop's season.
 */
import type { ShopEvent, ShopEventType } from '@contracts/index.js';
import { addDays } from '../metrics';
import { DEMO_PRODUCTS } from './catalog';

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Share of page views and how likely a viewer clicks, carts and buys. B01 converts poorly: buyers want colours. */
const TRAFFIC: Record<string, { share: number; click: number; cart: number; buy: number }> = {
  B01: { share: 10, click: 0.46, cart: 0.22, buy: 0.5 },
  B02: { share: 6, click: 0.42, cart: 0.3, buy: 0.55 },
  B03: { share: 5, click: 0.4, cart: 0.26, buy: 0.5 },
  B04: { share: 6, click: 0.5, cart: 0.24, buy: 0.45 },
  W01: { share: 12, click: 0.44, cart: 0.32, buy: 0.6 },
  W04: { share: 9, click: 0.4, cart: 0.26, buy: 0.55 },
  W14: { share: 6, click: 0.48, cart: 0.12, buy: 0.4 },
};
const DEFAULT_TRAFFIC = { share: 3, click: 0.36, cart: 0.25, buy: 0.55 };

export const DEMO_START = '2026-10-05';
export const DEMO_DAYS = 60;

export function demoEvents(seed = 7): ShopEvent[] {
  const rand = rng(seed);
  const weights = DEMO_PRODUCTS.map((p) => ({ id: p.id, ...(TRAFFIC[p.id] ?? DEFAULT_TRAFFIC) }));
  const totalShare = weights.reduce((s, w) => s + w.share, 0);
  const pick = () => {
    let r = rand() * totalShare;
    for (const w of weights) if ((r -= w.share) <= 0) return w;
    return weights[weights.length - 1];
  };

  const events: ShopEvent[] = [];
  let n = 0;
  let session = 0;
  for (let day = 0; day < DEMO_DAYS; day++) {
    const date = addDays(DEMO_START, day);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6 ? 1.25 : 1;
    const views = Math.round((70 + day * 1.6) * weekend * (0.85 + rand() * 0.3));
    for (let v = 0; v < views; v++) {
      const w = pick();
      const sessionId = `s_${++session}`;
      const personaId = `c_${1 + Math.floor(rand() * 900)}`;
      const minute = Math.floor(rand() * 14 * 60) + 8 * 60; // 08:00–22:00 local
      let at = minute * 60;
      const push = (type: ShopEventType) => {
        const hh = String(Math.floor(at / 3600) % 24).padStart(2, '0');
        const mm = String(Math.floor(at / 60) % 60).padStart(2, '0');
        const ss = String(at % 60).padStart(2, '0');
        const price = DEMO_PRODUCTS.find((p) => p.id === w.id)?.base_price ?? 0;
        events.push({
          id: `ev_${++n}`, sessionId, personaId, experimentId: null, arm: null,
          type, productId: w.id, value: type === 'buy' ? price : 0, at: `${date}T${hh}:${mm}:${ss}+08:00`,
        });
        at += 20 + Math.floor(rand() * 90);
      };
      push('view');
      if (rand() >= w.click) continue;
      push('click');
      if (rand() >= w.cart) continue;
      push('add_to_cart');
      if (rand() >= w.buy) continue;
      push('buy');
    }
  }
  return events;
}
