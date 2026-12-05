import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { EventName, EventPayloads } from '../contracts/index.js';
import { EventLogService } from './event-log.service.js';

/**
 * Typed wrapper around EventEmitter2: `bus.emit(EVENTS.proposalValidated, { proposal, verdict })`
 * only compiles with the right payload. Logs the event first, then runs the listeners. Owner: Jing Min.
 */
@Injectable()
export class EventBus {
  constructor(private readonly emitter: EventEmitter2, private readonly log: EventLogService) {}

  emit<N extends EventName>(name: N, payload: EventPayloads[N]): void {
    this.log.record(name, payload);
    this.emitter.emit(name, payload);
  }
}
