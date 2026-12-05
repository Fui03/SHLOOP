import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Post, Query } from '@nestjs/common';
import type { Arm, ShopEventInput, ShopEventType } from '../contracts/index.js';
import { TrackingService } from './tracking.service.js';

/**
 * The events table API. Owner: Jing Min.
 *   POST   /api/tracking/events            one event, an array, or { events: [...] }
 *   GET    /api/tracking/events            ?experimentId=&arm=&type=&buyerId=&limit=
 *   GET    /api/tracking/summary           ?experimentId=
 *   DELETE /api/tracking/events            demo reset
 */
@Controller('tracking')
export class TrackingController {
  constructor(private readonly tracking: TrackingService) {}

  @Post('events')
  @HttpCode(200)
  append(@Body() body: ShopEventInput | ShopEventInput[] | { events: ShopEventInput[] }) {
    const events = Array.isArray(body) ? body : 'events' in (body ?? {}) ? (body as { events: ShopEventInput[] }).events : [body as ShopEventInput];
    if (!Array.isArray(events) || events.length === 0) throw new BadRequestException('send an event, an array of events, or { events: [...] }');
    const { accepted, rejected } = this.tracking.append(events);
    return { accepted: accepted.length, rejected, file: this.tracking.file };
  }

  @Get('events')
  list(
    @Query('experimentId') experimentId?: string,
    @Query('arm') arm?: Arm,
    @Query('type') type?: ShopEventType,
    @Query('buyerId') buyerId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.tracking.list({ experimentId, arm, type, buyerId, limit: limit ? Number(limit) : undefined });
  }

  @Get('summary')
  summary(@Query('experimentId') experimentId?: string) {
    return this.tracking.summary(experimentId);
  }

  @Delete('events')
  clear() {
    return { deleted: this.tracking.clear() };
  }
}
