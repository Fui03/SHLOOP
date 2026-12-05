import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { EventBus } from '../common/event-bus.service.js';
import { LlmService } from '../common/llm.service.js';
import { PackService } from '../common/pack.service.js';
import { EVENTS, EventPayloads, Message, Proposal, StoreApi, TagResult, Trigger, Verdict } from '../contracts/index.js';
import type { Conversation, ConvoMessage } from './logic/conversation.js';
import { Attempt, diagnose, type Plan } from './logic/diagnose.js';
import { limiter, type Llm } from './logic/llm-json.js';
import { propose } from './logic/propose.js';
import { checkMerchantRules } from './logic/rule-check.js';
import { type ConversationTag, tagConversation } from './logic/tagger.js';
import { TriggerCounter } from './logic/trigger.js';
import { validateProposal } from './logic/validate.js';

/** A message as it may arrive: from a customer (default) or the shop's staff (replays of full conversations). */
export type IncomingMessage = Message & { from?: 'customer' | 'staff' };
/** A whole conversation, as in data/packs/<pack>/seed/enquiries.json. */
export interface IncomingEnquiry { id: string; customerId: string; messages: IncomingMessage[] }

const NO_MODEL: Llm = { enabled: false, chat: async () => { throw new Error('no model'); } };

/**
 * Conversation → tags → threshold → diagnose → propose → validate → merchant rules → event. Owner: Brian.
 *
 * Tagging reads the whole conversation (all its messages so far, staff replies included) and returns one
 * (product, topic) pair per problem in it, so one conversation can count towards several products. Each pair counts
 * the customer once. At the threshold the agent diagnoses from the conversations behind the pair, the product page
 * and the merchant's rules (markdown), writes the fix for the topic (rename, description, swap option, new bundle),
 * and checks it: rules.json without a model, then the merchant's rules with one (can only block).
 * The model goes through common/llm.service.ts; without a key the agent falls back to keyword tags and catalog facts.
 *
 * Questions also arrive from shoppers in the events table (tracking.question.asked). While a product is in an
 * A/B test, its questions are kept but don't count, so a second loop can't start mid-test. When the test ends,
 * the questions asked in the arm that is now live are counted again: if buyers still ask after a fix, a new loop
 * starts, and it sees the earlier attempts.
 */
@Injectable()
export class AgentService {
  private readonly log = new Logger('Agent');
  private readonly counter = new TriggerCounter(Number(process.env.SHLOOP_THRESHOLD ?? 5));
  private readonly conversations = new Map<string, Conversation>(); // enquiryId → its messages so far
  private readonly enquiryOf = new Map<string, string>(); // messageId → enquiryId
  private readonly tagCache = new Map<string, { size: number; tags: ConversationTag[]; by: 'llm' | 'keywords' }>(); // enquiryId → last tagging
  private readonly proposals = new Map<string, { proposal: Proposal; verdict: Verdict; plan?: Omit<Plan, 'diagnosis'>; diagnosis?: Plan['diagnosis']; writtenBy?: 'llm' | 'rules' }>();
  private readonly locked = new Map<string, string>(); // productId or '*' → experimentId
  private readonly running = new Set<string>(); // experiments started and not yet decided
  private readonly held = new Map<string, { message: Message; tag: TagResult }[]>(); // experimentId → questions during the test
  private readonly attempts = new Map<string, Attempt[]>(); // "<productId>|<topic>" → earlier fixes
  private readonly proposalKey = new Map<string, string>(); // proposalId → "<productId>|<topic>" it answers
  private readonly liveArmOf = new Map<string, 'A' | 'B'>(); // finished experimentId → the arm that stayed live
  private readonly inFlight = new Set<string>(); // "<productId>|<topic>" with a loop running now
  private readonly pending = new Set<Promise<unknown>>(); // model work not finished yet (see settle())
  private readonly sameText = new Map<string, Promise<{ tags: (Omit<ConversationTag, 'messageId'> & { line: number | null })[]; by: 'llm' | 'keywords' }>>(); // conversation content → its tags
  // tagging and the loop have their own queues, so a burst of shopper questions never delays a diagnosis
  private readonly tagGate = limiter(Number(process.env.SHLOOP_AGENT_CONCURRENCY ?? 6));
  private readonly loopGate = limiter(Math.max(2, Math.ceil(Number(process.env.SHLOOP_AGENT_CONCURRENCY ?? 6) / 2)));
  private readonly llm: Llm;
  private readonly rulesFile: string;
  private merchantRulesText: string;

  constructor(
    private readonly store: StoreApi,
    private readonly bus: EventBus,
    @Optional() llm?: LlmService,
    @Optional() pack?: PackService,
  ) {
    this.llm = llm ?? NO_MODEL;
    const dir = path.resolve(process.env.SHLOOP_STATE_DIR ?? path.join(import.meta.dirname, '../../../state'));
    this.rulesFile = path.join(dir, 'merchant-rules.md');
    this.merchantRulesText = fs.existsSync(this.rulesFile) ? fs.readFileSync(this.rulesFile, 'utf8') : (pack?.merchantRules() ?? '');
  }

  // ───────────── input: messages and whole conversations ─────────────

  /** One message. A customer message re-tags its whole conversation; a staff message is only kept as context. */
  async receive(message: IncomingMessage): Promise<TagResult> {
    const convo = this.remember(message.enquiryId ?? message.id, message.customerId, [message]);
    if (message.from === 'staff') return { messageId: message.id, productId: message.productId, topic: 'none', confidence: 1 };
    const tags = await this.track(this.tagged(convo));
    return this.route(message, tags);
  }

  /** A whole conversation at once (a replay of data/ enquiries): tagged once, counted against its last customer line. */
  async receiveEnquiry(e: IncomingEnquiry): Promise<{ enquiryId: string; tags: ConversationTag[]; by: 'llm' | 'keywords' }> {
    const convo = this.remember(e.id, e.customerId, e.messages.map((m) => ({ ...m, enquiryId: e.id, customerId: m.customerId ?? e.customerId })));
    const anchor = [...e.messages].reverse().find((m) => m.from !== 'staff');
    if (!anchor) return { enquiryId: e.id, tags: [], by: 'keywords' };
    await this.track(this.tagged(convo));
    const cached = this.tagCache.get(e.id)!;
    this.route({ ...anchor, enquiryId: e.id, customerId: anchor.customerId ?? e.customerId }, cached.tags);
    return { enquiryId: e.id, tags: cached.tags, by: cached.by };
  }

  private remember(enquiryId: string, customerId: string, messages: IncomingMessage[]): Conversation {
    const convo = this.conversations.get(enquiryId) ?? { enquiryId, customerId, messages: [] };
    for (const m of messages) {
      if (convo.messages.some((x) => x.id === m.id)) continue;
      const line: ConvoMessage = { id: m.id, from: m.from === 'staff' ? 'staff' : 'customer', text: m.text ?? '', productId: m.productId ?? null, at: m.at };
      convo.messages.push(line);
      this.enquiryOf.set(m.id, enquiryId);
    }
    this.conversations.set(enquiryId, convo);
    return convo;
  }

  /**
   * Tag a conversation once per new message (cached by how many messages it had). Conversations with the same content
   * (simulated shoppers reuse wordings; customers send the same one-liners) share one model call.
   */
  private async tagged(convo: Conversation): Promise<ConversationTag[]> {
    const cached = this.tagCache.get(convo.enquiryId);
    if (cached && cached.size === convo.messages.length) return cached.tags;
    const content = JSON.stringify(convo.messages.map((m) => [m.from, m.productId, m.text.trim().toLowerCase()]));
    let shared = this.sameText.get(content);
    if (!shared) {
      shared = this.tagGate(() => tagConversation(this.llm, convo, this.store.snapshot())).then(({ tags, by }) => ({
        by, tags: tags.map(({ messageId, ...t }) => ({ ...t, line: messageId ? convo.messages.findIndex((m) => m.id === messageId) : null })),
      }));
      this.sameText.set(content, shared);
    }
    const { tags, by } = await shared;
    const own = tags.map(({ line, ...t }) => ({ ...t, messageId: line !== null && line >= 0 ? (convo.messages[line]?.id ?? null) : null }));
    this.tagCache.set(convo.enquiryId, { size: convo.messages.length, tags: own, by });
    return own;
  }

  /** Each (product, topic) the conversation raises: hold it for a running test, or count it. */
  private route(message: Message, tags: ConversationTag[]): TagResult {
    const results = tags.length ? tags.map((t) => ({ messageId: message.id, productId: t.productId, topic: t.topic, confidence: t.confidence }) as TagResult)
      : [{ messageId: message.id, productId: message.productId, topic: 'none', confidence: 0.5 } as TagResult];
    for (const tag of results) {
      this.bus.emit(EVENTS.messageTagged, { message, tag });
      if (tag.topic === 'none') continue;

      // a late question from the arm that lost a finished test describes a page nobody sees any more
      const finished = message.experimentId ? this.liveArmOf.get(message.experimentId) : undefined;
      if (finished && message.arm && message.arm !== finished) continue;

      // a shopper inside a running test is held by that test, also when they ask about a page the test doesn't change
      // (a bundle test locks the bundle, but its shoppers land on, and ask about, the items in it)
      const inTest = message.experimentId && this.running.has(message.experimentId) ? message.experimentId : undefined;
      const testing = inTest ?? this.locked.get(tag.productId ?? '') ?? this.locked.get('*');
      if (testing) {
        const list = this.held.get(testing) ?? [];
        list.push({ message, tag });
        this.held.set(testing, list);
        continue;
      }
      this.count(message, tag);
    }
    return results[0];
  }

  @OnEvent(EVENTS.questionAsked)
  onQuestion({ message }: EventPayloads['tracking.question.asked']): void {
    void this.receive(message);
  }

  // ───────────── A/B tests lock and unlock products ─────────────

  @OnEvent(EVENTS.experimentStarted)
  onStarted({ experiment }: EventPayloads['abtest.experiment.started']): void {
    this.running.add(experiment.id);
    for (const t of experiment.targets ?? []) this.locked.set(t, experiment.id);
  }

  @OnEvent(EVENTS.experimentDecided)
  onDecided({ experiment, decision }: EventPayloads['abtest.experiment.decided']): void {
    this.running.delete(experiment.id);
    for (const [t, id] of [...this.locked]) if (id === experiment.id) this.locked.delete(t);
    const liveArm = decision.outcome === 'promote' ? 'B' : 'A';
    this.liveArmOf.set(experiment.id, liveArm);
    const key = this.proposalKey.get(experiment.proposal.id);
    if (key) {
      const types = experiment.proposal.patches.map((p) => p.type);
      this.attempts.set(key, [...(this.attempts.get(key) ?? []), { proposalId: experiment.proposal.id, experimentId: experiment.id, outcome: decision.outcome, patchTypes: types }]);
    }
    for (const t of experiment.targets ?? []) this.counter.reset(t === '*' ? null : t);

    // questions asked during the test: those about the page that is now live count from here on
    // (a shopper outside the test saw the old page, i.e. arm A)
    const questions = this.held.get(experiment.id) ?? [];
    this.held.delete(experiment.id);
    for (const { message, tag } of questions) if ((message.arm ?? 'A') === liveArm) this.count(message, tag);
  }

  // ───────────── the loop ─────────────

  private count(message: Message, tag: TagResult): void {
    const trigger = this.counter.add(message, tag);
    if (trigger) void this.track(this.runLoop(trigger));
  }

  private async runLoop(trigger: Trigger): Promise<void> {
    const key = `${trigger.productId ?? '*'}|${trigger.topic}`;
    if (this.inFlight.has(key)) return;
    this.inFlight.add(key);
    try {
      this.bus.emit(EVENTS.triggerReached, { trigger });
      const attempts = this.attempts.get(key) ?? [];
      const view = this.store.snapshot();
      const rules = this.store.rules();
      const convos = this.conversationsFor(trigger);
      const plan = await this.loopGate(() => diagnose(this.llm, trigger, view, convos, attempts, this.merchantRulesText));
      const written = await this.loopGate(() => propose(this.llm, plan, trigger, view, rules, convos, this.merchantRulesText, attempts.length + 1));
      const proposal: Proposal = written?.proposal ?? {
        id: `prop_${plan.diagnosis.id}`, diagnosisId: plan.diagnosis.id, hypothesis: plan.why || 'no change', patches: [], createdAt: new Date().toISOString(),
      };
      let verdict = written
        ? validateProposal(proposal, view, rules)
        : { proposalId: proposal.id, status: 'fail' as const, violations: [`no change proposed (${plan.action}): ${plan.why || 'nothing on the page can fix it'}`] };
      verdict = await this.loopGate(() => checkMerchantRules(this.llm, proposal, view, this.merchantRulesText, verdict));
      const { diagnosis, ...rest } = plan;
      this.proposals.set(proposal.id, { proposal, verdict, plan: rest, diagnosis, writtenBy: written?.by });
      this.proposalKey.set(proposal.id, key);
      this.log.log(`${key}: ${plan.action} (${plan.by}) → ${verdict.status}${verdict.violations.length ? `: ${verdict.violations.join('; ')}` : ''}`);

      if (verdict.status === 'pass') this.bus.emit(EVENTS.proposalValidated, { proposal, verdict });
      else if (verdict.status === 'needs_approval') this.bus.emit(EVENTS.proposalNeedsApproval, { proposal, verdict });
      else {
        // no test will ever end for this proposal, so nothing would re-arm the counter: remember the rejection and
        // start counting afresh, so if buyers keep asking a new loop tries again and sees why this one failed
        const patchTypes = proposal.patches.map((p) => p.type);
        this.attempts.set(key, [...attempts, { proposalId: proposal.id, experimentId: null, outcome: 'rejected', patchTypes, violations: verdict.violations }]);
        this.counter.clear(trigger.productId, trigger.topic);
        this.bus.emit(EVENTS.proposalRejected, { proposal, verdict });
      }
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** The conversations behind a trigger, most recent last (at most 12, so the prompt stays small). */
  private conversationsFor(trigger: Trigger): Conversation[] {
    const ids = [...new Set(trigger.messageIds.map((id) => this.enquiryOf.get(id)).filter((x): x is string => Boolean(x)))];
    return ids.map((id) => this.conversations.get(id)!).filter(Boolean).slice(-12);
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p)).catch(() => {});
    return p;
  }

  /** Resolves once every tagging and loop started so far has finished (replays and tests wait on it). */
  async settle(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  // ───────────── merchant ─────────────

  /** The merchant approved a proposal that needed approval: it now goes to A/B like any other. */
  approve(proposalId: string): boolean {
    const row = this.proposals.get(proposalId);
    if (!row || row.verdict.status !== 'needs_approval') return false;
    row.verdict = { ...row.verdict, status: 'pass' };
    this.bus.emit(EVENTS.proposalValidated, { proposal: row.proposal, verdict: row.verdict });
    return true;
  }

  merchantRules(): { markdown: string; file: string | null } {
    return { markdown: this.merchantRulesText, file: fs.existsSync(this.rulesFile) ? this.rulesFile : null };
  }

  /** The merchant rewrote their rules: used by every loop from now on, and kept across restarts. */
  setMerchantRules(markdown: string): { markdown: string; file: string } {
    this.merchantRulesText = markdown;
    fs.mkdirSync(path.dirname(this.rulesFile), { recursive: true });
    fs.writeFileSync(this.rulesFile, markdown);
    return { markdown, file: this.rulesFile };
  }

  // ───────────── read models ─────────────

  topics() {
    return this.counter.counts();
  }

  listProposals() {
    return [...this.proposals.values()];
  }

  /** Earlier fixes per product and topic, and how they ended. */
  history() {
    return [...this.attempts.entries()].map(([key, attempts]) => {
      const [productId, topic] = key.split('|');
      return { productId: productId === '*' ? null : productId, topic, attempts };
    });
  }

  /** How a conversation was tagged (for the dashboard and for checking the tagger). */
  tagsOf(enquiryId: string) {
    const c = this.tagCache.get(enquiryId);
    return c ? { enquiryId, tags: c.tags, by: c.by } : null;
  }
}
