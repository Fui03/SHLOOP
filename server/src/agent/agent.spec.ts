import * as fs from 'node:fs';
import * as path from 'node:path';
import messages from '../contracts/fixtures/messages.json' with { type: 'json' };
import storeView from '../contracts/fixtures/store-view.json' with { type: 'json' };
import type { EventBus } from '../common/event-bus.service.js';
import { PackService } from '../common/pack.service.js';
import { FakeStoreApi } from '../contracts/fakes.js';
import { StoreService } from '../store/store.service.js';
import { EVENTS, type Decision, type Experiment, type Message, type Proposal, type StoreView } from '../contracts/index.js';
import { AgentService } from './agent.service.js';
import { tagByKeywords } from './logic/tagger.js';
import { TriggerCounter } from './logic/trigger.js';
import { validateProposal } from './logic/validate.js';

const msg = (i: number, customerId: string): Message => ({ ...(messages[0] as Message), id: `m_${i}`, customerId });

describe('agent logic', () => {
  it('tags a swap question as bundle_swap', () => {
    expect(tagByKeywords(messages[1] as Message).topic).toBe('bundle_swap');
  });

  it('fires once when distinct customers reach the threshold', () => {
    const counter = new TriggerCounter(3);
    const tag = { messageId: 'x', productId: 'B01', topic: 'bundle_swap' as const, confidence: 1 };
    expect(counter.add(msg(1, 'a'), tag)).toBeNull();
    expect(counter.add(msg(2, 'a'), tag)).toBeNull(); // same customer twice
    expect(counter.add(msg(3, 'b'), tag)).toBeNull();
    expect(counter.add(msg(4, 'c'), tag)?.count).toBe(3);
    expect(counter.add(msg(5, 'd'), tag)).toBeNull(); // already fired
  });

  it('fails a patch on an unknown product', () => {
    const proposal: Proposal = {
      id: 'p', diagnosisId: 'd', hypothesis: '', createdAt: '',
      patches: [{ id: 'x', type: 'add_faq', target: 'product:NOPE', payload: {}, sourceRefs: [] }],
    };
    expect(validateProposal(proposal, storeView as unknown as StoreView, {}).status).toBe('fail');
  });

  it('matches the expected verdict of every data/fixtures/patches/winter_* case', () => {
    const store = new StoreService(new PackService());
    const dir = path.join(import.meta.dirname, '../../../data/fixtures/patches');
    const files = fs.readdirSync(dir).filter((f) => f.startsWith('winter_'));
    expect(files.length).toBeGreaterThanOrEqual(20);
    for (const f of files) {
      const fx = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const verdict = validateProposal({ id: f, diagnosisId: 'd', hypothesis: '', createdAt: '', patches: fx.patches }, store.snapshot(), store.rules());
      expect({ f, status: verdict.status }).toEqual({ f, status: fx.expected.verdict });
    }
  });
});

describe('agent: questions during a test', () => {
  const setup = () => {
    process.env.SHLOOP_THRESHOLD = '2';
    const emitted: string[] = [];
    const agent = new AgentService(new FakeStoreApi(), { emit: (name: string) => emitted.push(name) } as unknown as EventBus);
    delete process.env.SHLOOP_THRESHOLD;
    return { agent, emitted };
  };
  const ask = (i: number, customerId: string, experimentId: string | null): Message => ({
    id: `q_${i}`, enquiryId: `q_${i}`, customerId, productId: 'W04', at: '2026-12-04T10:00:00Z', experimentId, arm: experimentId ? 'B' : null,
    text: "The description doesn't mention sizing. Which size should I get for Fleece-lined Leggings?",
  });
  // a bundle test locks the bundle B02, but its shoppers land on the leggings W04 and ask about them
  const bundleTest = { id: 'exp_t', targets: ['B02'], proposal: { id: 'p', patches: [] } } as unknown as Experiment;

  it("holds a test's shoppers' questions about items the test doesn't change, and counts them once it ends", async () => {
    const { agent, emitted } = setup();
    agent.onStarted({ experiment: bundleTest });
    await agent.receive(ask(1, 'a', 'exp_t'));
    await agent.receive(ask(2, 'b', 'exp_t'));
    expect(emitted).not.toContain(EVENTS.triggerReached); // no second loop on W04 mid-test
    agent.onDecided({ experiment: bundleTest, decision: { outcome: 'promote' } as Decision });
    expect(emitted).toContain(EVENTS.triggerReached); // counted for the arm now live (B)
  });

  it('after a rejected proposal, new customers asking start a new loop that sees the rejection', async () => {
    const { agent, emitted } = setup();
    const unknown = (i: number, customerId: string): Message => ({ ...ask(i, customerId, null), productId: 'NOPE' });
    await agent.receive(unknown(1, 'a'));
    await agent.receive(unknown(2, 'b'));
    await agent.settle();
    expect(emitted.filter((n) => n === EVENTS.proposalRejected)).toHaveLength(1);
    await agent.receive(unknown(3, 'c'));
    await agent.receive(unknown(4, 'd'));
    await agent.settle();
    expect(emitted.filter((n) => n === EVENTS.proposalRejected)).toHaveLength(2); // not stuck after the first
    const [row] = agent.history();
    expect(row).toMatchObject({ productId: 'NOPE', topic: 'product_description_misleading' });
    expect(row.attempts.map((a) => [a.outcome, a.experimentId])).toEqual([['rejected', null], ['rejected', null]]);
    expect(agent.listProposals().map((p) => p.proposal.id)).toEqual([
      'prop_diag_trg_NOPE_product_description_misleading_1', 'prop_diag_trg_NOPE_product_description_misleading_2',
    ]);
  });

  it('still counts questions from shoppers outside any test', async () => {
    const { agent, emitted } = setup();
    agent.onStarted({ experiment: bundleTest });
    await agent.receive(ask(1, 'a', null));
    await agent.receive(ask(2, 'b', null));
    expect(emitted).toContain(EVENTS.triggerReached);
  });
});
