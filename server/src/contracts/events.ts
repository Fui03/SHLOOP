/**
 * Internal event names and payloads (@nestjs/event-emitter). Owner: Wei Jin.
 * The pipeline is the chain of these events; no module calls another module's internals.
 *
 *   Loop:    agent.message.tagged → agent.trigger.reached → agent.proposal.validated → abtest.experiment.started
 *            (the loop pauses: the experiment is live and waits for shoppers)
 *   Traffic: tracking.events.appended (+ tracking.question.asked for every `ask`)
 *            → at the threshold: abtest.experiment.evaluated → abtest.experiment.decided → store.version.created
 *   agent.proposal.needs_approval → (merchant inbox)
 */
import type { Comparison, Decision, Experiment } from './experiment.js';
import type { Proposal, TagResult, Trigger, Verdict } from './enquiry.js';
import type { Message } from './enquiry.js';
import type { StoreVersion } from './domain.js';

export const EVENTS = {
  messageTagged: 'agent.message.tagged',
  triggerReached: 'agent.trigger.reached',
  proposalValidated: 'agent.proposal.validated',
  proposalNeedsApproval: 'agent.proposal.needs_approval',
  proposalRejected: 'agent.proposal.rejected',
  experimentStarted: 'abtest.experiment.started',
  experimentDecided: 'abtest.experiment.decided',
  storeVersionCreated: 'store.version.created',
  experimentEvaluated: 'abtest.experiment.evaluated',
  eventsAppended: 'tracking.events.appended',
  questionAsked: 'tracking.question.asked',
} as const;
export type EventName = (typeof EVENTS)[keyof typeof EVENTS];

export interface EventPayloads {
  'agent.message.tagged': { message: Message; tag: TagResult };
  'agent.trigger.reached': { trigger: Trigger };
  'agent.proposal.validated': { proposal: Proposal; verdict: Verdict };
  'agent.proposal.needs_approval': { proposal: Proposal; verdict: Verdict };
  'agent.proposal.rejected': { proposal: Proposal; verdict: Verdict };
  'abtest.experiment.started': { experiment: Experiment };
  'abtest.experiment.decided': { experiment: Experiment; decision: Decision };
  'store.version.created': { version: StoreVersion };
  /** Every evaluation, including a first "hold" that keeps the test running. */
  'abtest.experiment.evaluated': { experiment: Experiment; comparison: Comparison; decision: Decision; final: boolean };
  'tracking.events.appended': { count: number; experimentIds: string[] };
  /** A shopper's `ask` event, as a Message for the agent. */
  'tracking.question.asked': { message: Message };
}

/** One row of the append-only event log (common/event-log). */
export interface LoggedEvent<N extends EventName = EventName> {
  seq: number;
  at: string;
  name: N;
  payload: EventPayloads[N];
}
