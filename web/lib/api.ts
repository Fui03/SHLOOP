/**
 * Typed API client for client components. Owner: Wing Yi.
 * The browser calls /api/*, which next.config.ts forwards to the Nest server.
 * With NEXT_PUBLIC_FIXTURES=1 (npm run dev:web:fixtures) every call returns sample data from the contracts,
 * so the dashboard can be built before the server is.
 */
import type { Experiment, LoggedEvent, Overview, Product, Proposal, ShopEvent, StoreVersion, Topic, Verdict } from '@contracts/index.js';
import overview from '@contracts/fixtures/overview.json';
import { DEMO_PRODUCTS } from './demo/catalog';
import { demoEvents } from './demo/events';
import { DEMO_EXPERIMENTS, demoExperimentEvents } from './demo/experiments';
import { demoQuestionLog } from './demo/questions';
import { DEMO_DEMAND_GAPS, DEMO_PROPOSALS, DEMO_TOPICS } from './demo/insights';

/** Distinct customers who asked about `topic` for a product (null = the store); `examples` are sample questions. */
export type TopicCount = { productId: string | null; topic: Topic; customers: number; examples?: string[] };
export type ProposalRow = { proposal: Proposal; verdict: Verdict };
/** GET /api/tracking/summary: counts in the shop events table (state/shop-events.jsonl). */
export type TrackingSummary = { file: string; events: number; buyers: number; byType: Record<string, number>; byArm: Record<string, Record<string, number>> };

function summarizeEvents(events: ShopEvent[]): TrackingSummary {
  const byType: Record<string, number> = {};
  const byArm: Record<string, Record<string, number>> = {};
  for (const e of events) {
    byType[e.type] = (byType[e.type] ?? 0) + 1;
    const arm = e.arm ?? 'live';
    (byArm[arm] ??= {})[e.type] = (byArm[arm][e.type] ?? 0) + 1;
  }
  return { file: 'state/shop-events.jsonl (demo data)', events: events.length, buyers: new Set(events.map((e) => e.buyerId ?? e.sessionId)).size, byType, byArm };
}

/** Fixture mode: contracts samples plus a month of demo data for the winter shop (lib/demo). */
const FIXTURES: Record<string, () => unknown> = {
  '/analytics/overview': () => ({ ...overview, demandGaps: DEMO_DEMAND_GAPS }),
  '/analytics/events': () => demoEvents(),
  '/store/products': () => DEMO_PRODUCTS,
  '/store/versions': () => [],
  '/experiments': () => DEMO_EXPERIMENTS,
  '/agent/topics': () => DEMO_TOPICS,
  '/agent/proposals': () => DEMO_PROPOSALS,
  '/events': () => demoQuestionLog(),
  '/tracking/events?limit=200': () => demoEvents().slice(-200),
  '/tracking/summary': () => summarizeEvents(demoEvents()),
};

const useFixtures = process.env.NEXT_PUBLIC_FIXTURES === '1';

async function get<T>(path: string): Promise<T> {
  if (useFixtures) {
    const experimentEvents = path.match(/^\/experiments\/([^/]+)\/events$/);
    const data = experimentEvents ? demoExperimentEvents(experimentEvents[1]) : FIXTURES[path]?.();
    return structuredClone(data) as T;
  }
  const res = await fetch(`/api${path}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return (await res.json()) as T;
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  if (useFixtures) return { ok: true } as T;
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return (await res.json()) as T;
}

export const api = {
  overview: () => get<Overview>('/analytics/overview'),
  /** Raw shopper events (view / click / add_to_cart / buy) behind the overview numbers. */
  shopEvents: () => get<ShopEvent[]>('/analytics/events'),
  products: () => get<Product[]>('/store/products'),
  versions: () => get<StoreVersion[]>('/store/versions'),
  experiments: () => get<Experiment[]>('/experiments'),
  /** Shopper events of one experiment, both arms (per-arm numbers while it is still running). */
  experimentEvents: (id: string) => get<ShopEvent[]>(`/experiments/${encodeURIComponent(id)}/events`),
  topics: () => get<TopicCount[]>('/agent/topics'),
  proposals: () => get<ProposalRow[]>('/agent/proposals'),
  approve: (proposalId: string) => post<{ ok: boolean }>(`/agent/proposals/${proposalId}/approve`),
  /** The pipeline's event log. Every buyer question appears here as an `agent.message.tagged` event. */
  events: () => get<LoggedEvent[]>('/events'),
  /** The latest rows of the shop events table, for the Shop events page. */
  latestShopEvents: () => get<ShopEvent[]>('/tracking/events?limit=200'),
  trackingSummary: () => get<TrackingSummary>('/tracking/summary'),
};
