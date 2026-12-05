import { Controller, Get, Query } from '@nestjs/common';
import { EventLogService } from './event-log.service.js';

@Controller('events')
export class EventsController {
  constructor(private readonly log: EventLogService) {}

  /** GET /api/events?after=<seq> — the pipeline's event log, for the dashboard's activity feed. */
  @Get()
  list(@Query('after') after?: string) {
    return this.log.list(Number(after ?? 0));
  }
}
