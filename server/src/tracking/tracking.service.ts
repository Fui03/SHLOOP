import { Injectable, Logger, Optional } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EventBus } from '../common/event-bus.service.js';
import { EVENTS, SHOP_EVENT_TYPES, ShopEvent, ShopEventFilter, ShopEventInput, ShopEventStore } from '../contracts/index.js';

/**
 * The shop events table: one JSON object per line in `<SHLOOP_STATE_DIR>/shop-events.jsonl`. Owner: Jing Min.
 * Kept in memory too, and reloaded from the file on start, so a restart keeps the history.
 * Mock storage for the hackathon: swap for a database later behind the same ShopEventStore token.
 */
@Injectable()
export class TrackingService extends ShopEventStore {
  private readonly log = new Logger('Tracking');
  readonly file: string;
  private rows: ShopEvent[] = [];

  constructor(@Optional() private readonly bus?: EventBus) {
    super();
    const dir = path.resolve(process.env.SHLOOP_STATE_DIR ?? path.join(import.meta.dirname, '../../../state'));
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'shop-events.jsonl');
    if (fs.existsSync(this.file)) {
      this.rows = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as ShopEvent);
      this.log.log(`loaded ${this.rows.length} events from ${this.file}`);
    }
  }

  append(inputs: ShopEventInput[]) {
    const accepted: ShopEvent[] = [];
    const rejected: { index: number; error: string }[] = [];
    inputs.forEach((input, index) => {
      const error = validate(input);
      if (error) return void rejected.push({ index, error });
      accepted.push({
        ...input,
        id: input.id ?? `ev_${this.rows.length + accepted.length + 1}`,
        at: input.at ?? new Date().toISOString(),
        value: input.value ?? 0,
        experimentId: input.experimentId ?? null,
        arm: input.arm ?? null,
        productId: input.productId ?? null,
      });
    });
    if (accepted.length) {
      fs.mkdirSync(path.dirname(this.file), { recursive: true }); // survives someone deleting state/ while running
      fs.appendFileSync(this.file, accepted.map((e) => JSON.stringify(e)).join('\n') + '\n');
      this.rows.push(...accepted);
      this.announce(accepted);
    }
    return { accepted, rejected };
  }

  list(filter: ShopEventFilter = {}): ShopEvent[] {
    const out = this.rows.filter(
      (e) =>
        (!filter.experimentId || e.experimentId === filter.experimentId) &&
        (!filter.arm || e.arm === filter.arm) &&
        (!filter.type || e.type === filter.type) &&
        (!filter.buyerId || e.buyerId === filter.buyerId),
    );
    return filter.limit ? out.slice(-filter.limit) : out;
  }

  /**
   * Questions go to the agent first (so they are recorded before any decision), then the A/B module hears that
   * its experiments have new events.
   */
  private announce(events: ShopEvent[]): void {
    if (!this.bus) return;
    for (const e of events) {
      if (e.type !== 'ask') continue;
      this.bus.emit(EVENTS.questionAsked, {
        message: {
          id: e.id, enquiryId: e.sessionId, customerId: e.buyerId ?? e.sessionId, productId: e.productId,
          text: e.text ?? e.reason ?? '', at: e.at, experimentId: e.experimentId, arm: e.arm, source: e.source,
        },
      });
    }
    const experimentIds = [...new Set(events.map((e) => e.experimentId).filter((x): x is string => Boolean(x)))];
    this.bus.emit(EVENTS.eventsAppended, { count: events.length, experimentIds });
  }

  /** Counts by event type (and by arm when given an experiment). */
  summary(experimentId?: string) {
    const rows = this.list({ experimentId });
    const byType: Record<string, number> = {};
    const byArm: Record<string, Record<string, number>> = {};
    for (const e of rows) {
      byType[e.type] = (byType[e.type] ?? 0) + 1;
      const arm = e.arm ?? 'live';
      (byArm[arm] ??= {})[e.type] = (byArm[arm][e.type] ?? 0) + 1;
    }
    return {
      file: this.file,
      events: rows.length,
      buyers: new Set(rows.map((e) => e.buyerId ?? e.sessionId)).size,
      byType,
      byArm,
    };
  }

  /** Empties the table and the file (demo reset). */
  clear(): number {
    const n = this.rows.length;
    this.rows = [];
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, '');
    return n;
  }
}

function validate(e: ShopEventInput): string | null {
  if (!e || typeof e !== 'object') return 'not an object';
  if (!e.sessionId) return 'sessionId is required';
  if (!e.personaId) return 'personaId is required';
  if (!(SHOP_EVENT_TYPES as readonly string[]).includes(e.type)) return `type must be one of ${SHOP_EVENT_TYPES.join(', ')}`;
  if (e.arm != null && e.arm !== 'A' && e.arm !== 'B') return 'arm must be A, B or null';
  if (e.value != null && (typeof e.value !== 'number' || e.value < 0)) return 'value must be a number ≥ 0';
  if (e.type === 'buy' && !(e.value > 0)) return 'buy needs value > 0';
  return null;
}
