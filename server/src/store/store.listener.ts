import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { EventBus } from '../common/event-bus.service.js';
import { EVENTS, EventPayloads, StoreApi } from '../contracts/index.js';

/** Promoted experiments become a new live version. Owner: Wing Yi. */
@Injectable()
export class StoreListener {
  constructor(private readonly store: StoreApi, private readonly bus: EventBus) {}

  // first in line: the agent reacts to the same event by starting its own test, which must copy the new version
  @OnEvent(EVENTS.experimentDecided, { prependListener: true })
  onDecided({ experiment, decision }: EventPayloads['abtest.experiment.decided']): void {
    if (decision.outcome !== 'promote') return;
    const version = this.store.apply(experiment.proposal.patches, `experiment ${experiment.id} promoted`);
    this.bus.emit(EVENTS.storeVersionCreated, { version });
  }
}
