import { Injectable } from '@nestjs/common';
import { PackService } from '../common/pack.service.js';
import {
  AnalyticsApi, Arm, ArmMetrics, CompareOptions, Comparison, Decision, DecideOptions, DecisionRule, Overview, ShopEvent,
} from '../contracts/index.js';
import { decide } from './logic/decide.js';
import { compareArms, summarize } from './logic/metrics.js';

/**
 * Real analytics. Owner: Wei Jin.
 * Not wired yet: AnalyticsModule still provides FakeAnalyticsApi. Switch in analytics.module.ts when ready.
 */
@Injectable()
export class AnalyticsService extends AnalyticsApi {
  constructor(private readonly pack: PackService) {
    super();
  }

  summarize(events: ShopEvent[], arm: Arm): ArmMetrics {
    return summarize(events, arm);
  }

  compare(control: ShopEvent[], treatment: ShopEvent[], opts?: CompareOptions): Comparison {
    return compareArms(control, treatment, opts);
  }

  decide(comparison: Comparison, rule: DecisionRule | undefined, opts?: DecideOptions): Decision {
    return decide(comparison, rule, opts);
  }

  overview(): Overview {
    type SiteDay = { date: string; sessions: number; orders: number; revenue_myr?: number; website_revenue_myr?: number; marketplace_revenue_myr?: number; product_page_views?: number };
    const events = this.pack.read<{ site_daily?: SiteDay[] }>('events');
    const days = events?.site_daily ?? [];
    const sessions = days.reduce((s, d) => s + (d.sessions ?? 0), 0);
    const orders = days.reduce((s, d) => s + (d.orders ?? 0), 0);
    return {
      revenueByDay: days.map((d) => ({ date: d.date, orders: d.orders ?? 0, revenue: d.revenue_myr ?? (d.website_revenue_myr ?? 0) + (d.marketplace_revenue_myr ?? 0) })),
      conversionRate: sessions ? orders / sessions : 0,
      ctr: 0, // TODO(Wei Jin): from product_daily (views → add_to_cart) or simulated events
      topicsByProduct: [], // TODO(Wei Jin): from agent.message.tagged in the event log
      demandGaps: [], // TODO(Wei Jin): item_not_found messages grouped by item
    };
  }
}
