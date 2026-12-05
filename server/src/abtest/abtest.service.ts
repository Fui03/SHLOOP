import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { OnEvent } from '@nestjs/event-emitter';
import { EventBus } from '../common/event-bus.service.js';
import {
  AnalyticsApi, Arm, EVENTS, EventPayloads, Experiment, Proposal, ShopEvent, ShopEventStore, StoreApi, StoreView,
} from '../contracts/index.js';
import {
  audienceOf, dueForEvaluation, finishedBuyers, hashArm, inExperiment, MAX_LOOKS, otherArm, overlaps, targetsOf, testKindOf,
} from './logic/live.js';

export interface AssignRequest { buyerId: string; pairId?: string; productId?: string | null }
export interface Assignment { buyerId: string; experimentId: string | null; arm: Arm | null }

/**
 * Live A/B tests. Owner: Jing Min.
 *
 *   agent.proposal.validated → create the experiment (running: arm A = live store, arm B = live + patches). Stop.
 *   Shoppers arrive (POST /api/experiments/assign) → each gets an arm → their events go to the events table.
 *   tracking.events.appended → once both arms have `threshold` finished buyers → compare → decide.
 *   Judged by kind: a content fix on fewer shoppers asking, a bundle / option change on conversion (logic/live.ts).
 *   "hold" at the threshold keeps it running to twice the threshold, then it closes as held.
 * One running experiment per audience: tests that would take the same shoppers (the same page, or a bundle and the
 * items inside it) run one after another, first come first served; later ones wait in the queue.
 */
@Injectable()
export class AbtestService {
  private readonly log = new Logger('Abtest');
  private readonly experiments = new Map<string, Experiment>();
  private readonly views = new Map<string, { A: StoreView; B: StoreView }>();
  private readonly arms = new Map<string, Map<string, Arm>>(); // experimentId → buyerId → arm
  private readonly pairs = new Map<string, Map<string, Arm>>(); // experimentId → pairId → first twin's arm
  private readonly audiences = new Map<string, string[]>(); // experimentId → pages whose shoppers it takes
  readonly threshold = Number(process.env.SHLOOP_BUYERS_PER_ARM ?? 100);
  /**
   * Different on every server start. Experiments live in memory but the events table is kept on disk, so ids must
   * never repeat across restarts, or a new test would count an old test's shoppers (exp_<boot>_001, exp_<boot>_002…).
   */
  readonly boot = randomBytes(3).toString('hex');

  constructor(
    private readonly store: StoreApi,
    private readonly analytics: AnalyticsApi,
    private readonly bus: EventBus,
    private readonly shopEvents: ShopEventStore,
  ) {}

  @OnEvent(EVENTS.proposalValidated)
  onValidated({ proposal }: EventPayloads['agent.proposal.validated']): void {
    this.create(proposal);
  }

  /** Set up a live experiment for a proposal (queued if its products already have one running). */
  create(proposal: Proposal, seed = 42): Experiment {
    const targets = targetsOf(proposal.patches);
    const experiment: Experiment = {
      id: `exp_${this.boot}_${String(this.experiments.size + 1).padStart(3, '0')}`,
      proposal, controlVersionId: this.store.snapshot().versionId, status: 'queued',
      sessionsPerArm: this.threshold, seed, startedAt: new Date().toISOString(), finishedAt: null,
      result: null, decision: null, targets, threshold: this.threshold, buyersPerArm: { A: 0, B: 0 }, evaluations: 0,
      kind: testKindOf(proposal.patches),
    };
    this.experiments.set(experiment.id, experiment);
    const audience = audienceOf(targets, this.store.preview(proposal.patches));
    this.audiences.set(experiment.id, audience);
    // a test waits for any open test on the same shoppers, queued ones included, so it can't jump the queue
    // (the first running test on a shopper's page takes them all: a second one would never get any)
    const busy = this.list().some((e) => e.id !== experiment.id && isOpen(e) && overlaps(this.audienceOf(e), audience));
    if (!busy) this.start(experiment);
    return experiment;
  }

  private audienceOf(exp: Experiment): string[] {
    return this.audiences.get(exp.id) ?? audienceOf(exp.targets ?? [], this.views.get(exp.id)?.B);
  }

  /** Which arm each arriving shopper sees. Twins (same pairId) are split across the two arms. */
  assign(requests: AssignRequest[]): Assignment[] {
    return requests.map(({ buyerId, pairId, productId }) => {
      const exp = this.list().find((e) => e.status === 'running' && inExperiment(e.targets ?? [], productId, this.views.get(e.id)?.B));
      if (!exp) return { buyerId, experimentId: null, arm: null };
      const byBuyer = this.arms.get(exp.id)!;
      let arm = byBuyer.get(buyerId);
      if (!arm) {
        const twins = this.pairs.get(exp.id)!;
        const first = pairId ? twins.get(pairId) : undefined;
        arm = first ? otherArm(first) : hashArm(exp.id, pairId ?? buyerId);
        if (pairId && !first) twins.set(pairId, arm);
        byBuyer.set(buyerId, arm);
      }
      return { buyerId, experimentId: exp.id, arm };
    });
  }

  /** What a shopper sees: one arm of a test, or the live store when they're in no test. */
  viewFor(experimentId: string | null | undefined, arm: Arm | null | undefined): StoreView {
    return experimentId && arm ? this.storeFor(experimentId, arm) : this.store.snapshot();
  }

  /** The store a shopper in `arm` sees. */
  storeFor(id: string, arm: Arm): StoreView {
    const views = this.views.get(this.get(id).id);
    if (!views) throw new NotFoundException(`experiment ${id} has not started`);
    return views[arm];
  }

  @OnEvent(EVENTS.eventsAppended)
  onAppended({ experimentIds }: EventPayloads['tracking.events.appended']): void {
    for (const id of experimentIds) this.check(id);
  }

  /** Count finished buyers per arm; evaluate when the threshold is reached. */
  check(id: string): Experiment | undefined {
    const exp = this.experiments.get(id);
    if (!exp || exp.status !== 'running') return exp;
    const events = this.shopEvents.list({ experimentId: id });
    const done = finishedBuyers(events);
    exp.buyersPerArm = { A: done.A.size, B: done.B.size };
    if (!dueForEvaluation(exp.buyersPerArm, exp.threshold ?? this.threshold, exp.evaluations ?? 0)) return exp;
    return this.evaluate(exp, events, done);
  }

  private evaluate(exp: Experiment, events: ShopEvent[], done: { A: Set<string>; B: Set<string> }): Experiment {
    exp.status = 'evaluating';
    const of = (arm: Arm) => events.filter((e) => e.arm === arm && done[arm].has(e.buyerId ?? e.sessionId));
    const kind = exp.kind ?? testKindOf(exp.proposal.patches);
    const comparison = this.analytics.compare(of('A'), of('B'), { kind, targets: exp.targets });
    const look = (exp.evaluations ?? 0) + 1;
    const decision = this.analytics.decide(comparison, this.store.rules().decision, { look, looks: MAX_LOOKS });
    exp.evaluations = look;
    exp.result = comparison;
    const final = decision.outcome !== 'hold' || look >= MAX_LOOKS;
    this.bus.emit(EVENTS.experimentEvaluated, { experiment: exp, comparison, decision, final });
    if (!final) {
      exp.status = 'running'; // keep collecting buyers up to twice the threshold
      return exp;
    }
    exp.decision = decision;
    exp.finishedAt = new Date().toISOString();
    exp.status = decision.outcome === 'promote' ? 'promoted' : decision.outcome === 'demote' ? 'demoted' : 'held';
    this.log.log(`${exp.id} ${exp.status}: ${decision.reasons.join('; ')}`);
    this.bus.emit(EVENTS.experimentDecided, { experiment: exp, decision });
    this.startNextQueued();
    return exp;
  }

  private start(exp: Experiment): void {
    const control = this.store.snapshot();
    const armB = this.store.preview(exp.proposal.patches);
    this.views.set(exp.id, { A: control, B: armB });
    this.audiences.set(exp.id, audienceOf(exp.targets ?? [], armB));
    this.arms.set(exp.id, new Map());
    this.pairs.set(exp.id, new Map());
    Object.assign(exp, { status: 'running', controlVersionId: control.versionId, startedAt: new Date().toISOString() });
    this.bus.emit(EVENTS.experimentStarted, { experiment: exp });
  }

  /** Oldest first: a queued test starts when no running test and no older queued test takes the same shoppers. */
  private startNextQueued(): void {
    const waiting: string[][] = [];
    for (const exp of this.list()) {
      if (exp.status !== 'queued') continue;
      const audience = this.audienceOf(exp);
      const busy = waiting.some((a) => overlaps(a, audience)) ||
        this.list().some((e) => (e.status === 'running' || e.status === 'evaluating') && overlaps(this.audienceOf(e), audience));
      if (busy) waiting.push(audience);
      else this.start(exp);
    }
  }

  list(): Experiment[] {
    return [...this.experiments.values()];
  }

  get(id: string): Experiment {
    const e = this.experiments.get(id);
    if (!e) throw new NotFoundException(`no experiment ${id}`);
    return e;
  }

  eventsOf(id: string): ShopEvent[] {
    return this.shopEvents.list({ experimentId: id });
  }
}

const isOpen = (e: Experiment) => e.status === 'queued' || e.status === 'running' || e.status === 'evaluating';
