import { Controller, Get, Query } from '@nestjs/common';
import { AnalyticsApi, ShopEventStore } from '../contracts/index.js';
import type { Arm, ShopEventType } from '../contracts/index.js';

/** Owner: Wei Jin. */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsApi, private readonly shopEvents: ShopEventStore) {}

  @Get('overview')
  overview() {
    return this.analytics.overview();
  }

  /**
   * Raw shopper events behind the dashboard's numbers (the shop events table). Same filters as
   * GET /api/tracking/events: ?experimentId=&arm=&type=&buyerId=&limit=
   */
  @Get('events')
  events(
    @Query('experimentId') experimentId?: string,
    @Query('arm') arm?: Arm,
    @Query('type') type?: ShopEventType,
    @Query('buyerId') buyerId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.shopEvents.list({ experimentId, arm, type, buyerId, limit: limit ? Number(limit) : undefined });
  }
}
