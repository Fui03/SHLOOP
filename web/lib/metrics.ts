/**
 * Business-overview maths, as pure functions over shopper events and the catalog.
 *
 *   revenue          = Σ catalog price of the product in each `buy` event
 *   conversion rate  = buy events ÷ view events
 *   CTR              = click events ÷ view events
 *
 * Prices come from the catalog (`Product.base_price`), never from anything a model wrote. A buy of a product
 * that is no longer in the catalog falls back to the value recorded on the event.
 */
import type { DailyRevenue, Product, ShopEvent } from '@contracts/index.js';

export interface Funnel { views: number; clicks: number; addToCarts: number; buys: number }

export interface Summary extends Funnel {
  revenue: number;
  conversionRate: number;
  ctr: number;
  /** Average order value: revenue ÷ buys. */
  aov: number;
}

/** Round to sen (2 decimals), the way money is stored in data/. */
export const toSen = (x: number) => Math.round(x * 100) / 100;

const ratio = (n: number, d: number) => (d > 0 ? n / d : 0);

/** The local calendar day of an ISO timestamp ("2026-11-05T10:00:00+08:00" → "2026-11-05"). */
export const dayOf = (iso: string) => iso.slice(0, 10);

export function priceIndex(products: Product[]): Map<string, number> {
  return new Map(products.map((p) => [p.id, p.base_price]));
}

/** What one buy event earned: the catalog price of its product. */
export function saleValue(event: ShopEvent, prices: Map<string, number>): number {
  if (event.type !== 'buy') return 0;
  const price = event.productId ? prices.get(event.productId) : undefined;
  return price ?? event.value;
}

export function funnel(events: ShopEvent[]): Funnel {
  const f: Funnel = { views: 0, clicks: 0, addToCarts: 0, buys: 0 };
  for (const e of events) {
    if (e.type === 'view') f.views++;
    else if (e.type === 'click') f.clicks++;
    else if (e.type === 'add_to_cart') f.addToCarts++;
    else if (e.type === 'buy') f.buys++;
  }
  return f;
}

export function summarize(events: ShopEvent[], products: Product[]): Summary {
  const prices = priceIndex(products);
  const f = funnel(events);
  const revenue = toSen(events.reduce((sum, e) => sum + saleValue(e, prices), 0));
  return {
    ...f,
    revenue,
    conversionRate: ratio(f.buys, f.views),
    ctr: ratio(f.clicks, f.views),
    aov: toSen(ratio(revenue, f.buys)),
  };
}

/** Revenue and orders per day, oldest first, with a zero row for days that had no sales. */
export function revenueByDay(events: ShopEvent[], products: Product[]): DailyRevenue[] {
  const prices = priceIndex(products);
  const days = new Map<string, DailyRevenue>();
  for (const e of events) {
    const date = dayOf(e.at);
    const row = days.get(date) ?? { date, revenue: 0, orders: 0 };
    if (e.type === 'buy') {
      row.revenue += saleValue(e, prices);
      row.orders++;
    }
    days.set(date, row);
  }
  return [...days.values()]
    .map((r) => ({ ...r, revenue: toSen(r.revenue) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Split events into the latest `days` days and the `days` before them, counted back from the newest event.
 * Used for "last 30 days vs the 30 before".
 */
export function splitPeriods(events: ShopEvent[], days: number): { current: ShopEvent[]; previous: ShopEvent[]; from: string; to: string } {
  if (!events.length) return { current: [], previous: [], from: '', to: '' };
  const to = events.reduce((max, e) => (dayOf(e.at) > max ? dayOf(e.at) : max), '');
  const from = addDays(to, -(days - 1));
  const prevFrom = addDays(from, -days);
  const current: ShopEvent[] = [];
  const previous: ShopEvent[] = [];
  for (const e of events) {
    const d = dayOf(e.at);
    if (d >= from) current.push(e);
    else if (d >= prevFrom) previous.push(e);
  }
  return { current, previous, from, to };
}

/** Relative change from `before` to `now`; null when there is nothing to compare against. */
export function change(now: number, before: number): number | null {
  return before > 0 ? (now - before) / before : null;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
