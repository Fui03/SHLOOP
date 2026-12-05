import { Injectable } from '@nestjs/common';
import type { EventName, EventPayloads, LoggedEvent } from '../contracts/index.js';

/**
 * Append-only log of every pipeline event (in memory). The dashboard reads it through GET /api/events.
 * EventBus.emit records here *before* any listener runs, so the log is in cause → effect order.
 * Owner: Jing Min.
 */
@Injectable()
export class EventLogService {
  private rows: LoggedEvent[] = [];

  record<N extends EventName>(name: N, payload: EventPayloads[N]): void {
    this.rows.push({ seq: this.rows.length + 1, at: new Date().toISOString(), name, payload } as LoggedEvent);
  }

  list(after = 0): LoggedEvent[] {
    return this.rows.filter((r) => r.seq > after);
  }
}
