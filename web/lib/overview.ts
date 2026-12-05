/**
 * Loads what the Business overview page shows.
 *
 * Preferred: compute every number here from raw shopper events + the catalog (lib/metrics.ts), so the merchant
 * sees exactly how revenue, conversion and CTR are derived and can compare this period with the last one.
 * Fallback: if the server does not expose /analytics/events yet, show the server's own /analytics/overview.
 */
import type { DailyRevenue, Overview, Product } from '@contracts/index.js';
import { api, type ProposalRow, type TopicCount } from './api';
import { change, funnel, revenueByDay, splitPeriods, summarize, type Funnel, type Summary } from './metrics';

export const PERIOD_DAYS = 30;

export interface BusinessOverview {
  source: 'events' | 'server';
  from: string;
  to: string;
  current: Summary;
  /** Change vs the previous period, per metric; null when unknown. */
  delta: { revenue: number | null; conversionRate: number | null; ctr: number | null; buys: number | null };
  revenueByDay: DailyRevenue[];
  funnel: Funnel;
  demandGaps: Overview['demandGaps'];
  suggestions: ProposalRow[];
  products: Product[];
  /** Distinct buyers per (product, topic), to say how many asked behind each suggestion. */
  topics: TopicCount[];
}

const optional = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

export async function loadBusinessOverview(): Promise<BusinessOverview> {
  const [products, proposals, server, topics] = await Promise.all([
    optional(api.products(), [] as Product[]),
    optional(api.proposals(), [] as ProposalRow[]),
    optional(api.overview(), null),
    optional(api.topics(), [] as TopicCount[]),
  ]);
  const suggestions = proposals.filter((r) => r.verdict.status !== 'fail');
  const demandGaps = server?.demandGaps ?? [];

  const events = await api.shopEvents().catch(() => null);
  if (events?.length) {
    const { current, previous, from, to } = splitPeriods(events, PERIOD_DAYS);
    const now = summarize(current, products);
    const before = summarize(previous, products);
    return {
      source: 'events', from, to, current: now, products, demandGaps, suggestions, topics,
      delta: {
        revenue: change(now.revenue, before.revenue),
        conversionRate: change(now.conversionRate, before.conversionRate),
        ctr: change(now.ctr, before.ctr),
        buys: change(now.buys, before.buys),
      },
      revenueByDay: revenueByDay(current, products),
      funnel: funnel(current),
    };
  }

  if (!server) throw new Error('Could not load the overview from the server.');
  const revenue = server.revenueByDay.reduce((s, d) => s + d.revenue, 0);
  const buys = server.revenueByDay.reduce((s, d) => s + d.orders, 0);
  return {
    source: 'server', products, demandGaps, suggestions, topics,
    from: server.revenueByDay[0]?.date ?? '',
    to: server.revenueByDay.at(-1)?.date ?? '',
    current: { views: 0, clicks: 0, addToCarts: 0, buys, revenue, conversionRate: server.conversionRate, ctr: server.ctr, aov: buys ? revenue / buys : 0 },
    delta: { revenue: null, conversionRate: null, ctr: null, buys: null },
    revenueByDay: server.revenueByDay,
    funnel: { views: 0, clicks: 0, addToCarts: 0, buys },
  };
}
