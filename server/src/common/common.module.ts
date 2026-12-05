import { Global, Module } from '@nestjs/common';
import { EventBus } from './event-bus.service.js';
import { EventLogService } from './event-log.service.js';
import { EventsController } from './events.controller.js';
import { LlmService } from './llm.service.js';
import { PackService } from './pack.service.js';

/** Shared infrastructure, available everywhere. Owner: Jing Min. */
@Global()
@Module({
  controllers: [EventsController],
  providers: [PackService, LlmService, EventBus, EventLogService],
  exports: [PackService, LlmService, EventBus, EventLogService],
})
export class CommonModule {}
