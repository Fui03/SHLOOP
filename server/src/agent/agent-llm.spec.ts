/**
 * The agent with a model, stubbed: conversation tags, diagnose with the merchant's rules, the fix per topic,
 * prices from the catalog, and the merchant-rules check. Never calls the network.
 */
import type { EventBus } from '../common/event-bus.service.js';
import type { ChatMessage, LlmService } from '../common/llm.service.js';
import { PackService } from '../common/pack.service.js';
import { EVENTS, type Proposal } from '../contracts/index.js';
import { StoreService } from '../store/store.service.js';
import { AgentService, type IncomingEnquiry } from './agent.service.js';
import type { Conversation } from './logic/conversation.js';
import { DIAGNOSE_SYSTEM, type Plan } from './logic/diagnose.js';
import { buildPatches, PROPOSE_SYSTEM } from './logic/propose.js';
import { checkMerchantRules, RULE_CHECK_SYSTEM } from './logic/rule-check.js';
import { cleanTags, tagConversation, TAGGER_SYSTEM } from './logic/tagger.js';
import { validateProposal } from './logic/validate.js';

type Stage = 'tag' | 'diagnose' | 'propose' | 'check';
const stageOf = (system: string): Stage =>
  system === TAGGER_SYSTEM ? 'tag' : system === DIAGNOSE_SYSTEM ? 'diagnose' : system === PROPOSE_SYSTEM ? 'propose' : system === RULE_CHECK_SYSTEM ? 'check' : (() => { throw new Error('unknown prompt'); })();

/** A model that answers each stage with a canned JSON object, and records what it was asked. */
function stubModel(answers: Partial<Record<Stage, (prompt: string) => unknown>>) {
  const asked: { stage: Stage; prompt: string }[] = [];
  const llm = {
    enabled: true, model: 'stub',
    chat: async (messages: ChatMessage[]) => {
      const stage = stageOf(messages[0].content);
      const prompt = messages[1].content;
      asked.push({ stage, prompt });
      const answer = answers[stage];
      if (!answer) throw new Error(`no answer for ${stage}`);
      return JSON.stringify(answer(prompt));
    },
  };
  return { llm: llm as unknown as LlmService, asked };
}

const store = () => new StoreService(new PackService());
const convo = (id: string, customerId: string, lines: [('customer' | 'staff'), string, string | null][]): IncomingEnquiry => ({
  id, customerId,
  messages: lines.map(([from, text, productId], i) => ({ id: `${id}_${i + 1}`, enquiryId: id, customerId, from, text, productId, at: `2026-11-0${i + 1}T10:00:00Z` })),
});

describe('tagger with a model', () => {
  const c: Conversation = {
    enquiryId: 'eq_1', customerId: 'c1',
    messages: [
      { id: 'eq_1_1', from: 'customer', text: 'For the Legs Warm Set can I change the socks to crew?', productId: 'B02', at: '' },
      { id: 'eq_1_2', from: 'staff', text: 'Only ankle socks in the set', productId: 'B02', at: '' },
      { id: 'eq_1_3', from: 'customer', text: 'Also the leggings, which size for 165cm?', productId: null, at: '' },
    ],
  };

  it('keeps one (product, topic) per problem, drops unknown products, non-agent topics and duplicates', () => {
    const raw = { tags: [
      { productId: 'B02', topic: 'bundle_swap', confidence: 0.9, messageId: 'eq_1_1' },
      { productId: 'W04', topic: 'product_description_misleading', confidence: 0.8, messageId: 'eq_1_3' },
      { productId: 'B02', topic: 'bundle_swap', confidence: 0.6, messageId: 'eq_1_1' }, // duplicate
      { productId: 'X99', topic: 'product_name_misleading', messageId: 'nope' }, // unknown product → store-wide, unknown line → null
      { productId: 'W04', topic: 'policy_misleading' }, // not an agent topic
    ] };
    const tags = cleanTags(raw, c, store().snapshot());
    expect(tags.map((t) => [t.productId, t.topic, t.messageId])).toEqual([
      ['B02', 'bundle_swap', 'eq_1_1'], ['W04', 'product_description_misleading', 'eq_1_3'], [null, 'product_name_misleading', null],
    ]);
  });

  it('reads the whole conversation, staff replies included; falls back to keywords when the model fails', async () => {
    const { llm, asked } = stubModel({ tag: () => ({ tags: [{ productId: 'B02', topic: 'bundle_swap', messageId: 'eq_1_1' }] }) });
    expect((await tagConversation(llm, c, store().snapshot())).by).toBe('llm');
    expect(asked[0].prompt).toContain('staff (about B02): Only ankle socks in the set');
    const broken = stubModel({});
    const fallback = await tagConversation(broken.llm, c, store().snapshot());
    expect(fallback).toMatchObject({ by: 'keywords', tags: [{ productId: 'B02', topic: 'bundle_swap' }] });
  });
});

describe('fixes per topic, priced from the catalog', () => {
  const plan = (action: Plan['action'], productId: string | null, productIds: string[] = []): Plan => ({
    diagnosis: { id: 'diag_t_1', triggerId: 't', rootCause: '', evidence: [], reasoning: [] }, action, productId, productIds, why: '', by: 'llm',
  });
  const s = store();

  it('rename and rewrite_description change the name or the description', () => {
    expect(buildPatches(plan('rename', 'B03'), { name: 'Layer Duo (1 Warm + 1 Light thermal top)' }, s.snapshot(), s.rules(), 't')[0])
      .toMatchObject({ type: 'update_content', target: 'product:B03', payload: { field: 'name', value: 'Layer Duo (1 Warm + 1 Light thermal top)' } });
    expect(buildPatches(plan('rewrite_description', 'W04'), { description: 'Snug fit.' }, s.snapshot(), s.rules(), 't')[0])
      .toMatchObject({ type: 'update_content', payload: { field: 'description', value: 'Snug fit.' } });
  });

  it('a swap costs the catalog price difference, whatever the model says', () => {
    const [patch] = buildPatches(plan('add_swap_option', 'B02', ['W07']), { label: 'Swap the socks', swaps: [{ slot: 'socks_1', productIds: ['W07', 'B01'] }] }, s.snapshot(), s.rules(), 't');
    expect(patch).toMatchObject({ type: 'add_option_group', target: 'product:B02' });
    const slot = (patch.payload as { slots: { slot: string; values: { id: string; surcharge: number }[] }[] }).slots[0];
    expect(slot).toMatchObject({ slot: 'socks_1', values: [{ id: 'W06', surcharge: 0 }, { id: 'W07', surcharge: 2 }] }); // RM17 − RM15; a bundle can't fill a slot
  });

  it("colour and warmth choices inside a bundle use the seller's listed surcharges; values the rules don't allow are dropped", () => {
    const b01 = buildPatches(plan('add_swap_option', 'B01'), { swaps: [{ slot: 'top_1', values: ['beige', 'dusty_pink'] }, { slot: 'top_2', values: ['navy'] }] }, s.snapshot(), s.rules(), 't');
    expect(b01[0].payload).toMatchObject({ id: 'colour_t', type: 'slots', slots: [
      { slot: 'top_1', default: 'grey', values: [{ id: 'grey', surcharge: 0 }, { id: 'beige', surcharge: 0 }] }, // dusty_pink isn't a W01 colour
      { slot: 'top_2', values: [{ id: 'grey' }, { id: 'navy', surcharge: 0 }] },
    ] });
    const b03 = buildPatches(plan('add_swap_option', 'B03'), { swaps: [{ slot: 'top_light', values: ['warm', 'extra', 'ultra'] }] }, s.snapshot(), s.rules(), 't');
    expect(b03[0].payload).toMatchObject({ id: 'grade_t', slots: [{ slot: 'top_light', default: 'light', values: [{ id: 'light', surcharge: 0 }, { id: 'warm', surcharge: 10 }, { id: 'extra', surcharge: 26 }] }] }); // no Ultra: unavailable
    const byLabel = buildPatches(plan('add_swap_option', 'B03'), { swaps: [{ slot: 'top_light', values: ['Warm', 'Extra Warm (-5 to 0°C)'] }] }, s.snapshot(), s.rules(), 't');
    expect(byLabel[0].payload).toMatchObject({ slots: [{ values: [{ id: 'light' }, { id: 'warm', surcharge: 10 }, { id: 'extra', surcharge: 26 }] }] }); // labels resolve to ids
    for (const patches of [b01, b03]) expect(validateProposal({ id: 'p', diagnosisId: 'd', hypothesis: '', createdAt: '', patches }, s.snapshot(), s.rules()).status).toBe('pass');
  });

  it("a new bundle costs its items less the seller's max discount, and needs the merchant's approval", () => {
    const patches = buildPatches(plan('new_bundle', 'W04', ['W04', 'W07']), { name: 'Leggings + Crew Socks' }, s.snapshot(), s.rules(), 't');
    expect(patches[0]).toMatchObject({ type: 'add_bundle', target: 'product:B_W04_W07', payload: { id: 'B_W04_W07', price: 58.08 } }); // (49 + 17) × 0.88
    const proposal: Proposal = { id: 'p', diagnosisId: 'd', hypothesis: '', createdAt: '', patches };
    expect(validateProposal(proposal, s.snapshot(), s.rules()).status).toBe('needs_approval');
  });
});

describe('validator: unavailable values', () => {
  const s = store();
  const say = (value: string): Proposal => ({ id: 'p', diagnosisId: 'd', hypothesis: '', createdAt: '', patches: [{ id: 'x', type: 'update_content', target: 'product:W01', payload: { field: 'description', value }, sourceRefs: [] }] });
  it('offering Ultra Warm fails; saying it is not on sale yet does not', () => {
    expect(validateProposal(say('Pick Light, Warm, Extra or Ultra for the coldest trips.'), s.snapshot(), s.rules()).status).toBe('fail');
    expect(validateProposal(say('Light, Warm and Extra are on sale now. Ultra Warm is not available until mid-January.'), s.snapshot(), s.rules()).status).toBe('pass');
  });
});

describe('merchant rules check', () => {
  const s = store();
  const proposal: Proposal = { id: 'p', diagnosisId: 'd', hypothesis: 'h', createdAt: '', patches: [{ id: 'x', type: 'add_faq', target: 'product:B02', payload: {}, sourceRefs: [] }] };
  const pass = { proposalId: 'p', status: 'pass' as const, violations: [] };

  it('a broken rule fails the proposal; a failed check asks a person; no rules or no model changes nothing', async () => {
    const strict = stubModel({ check: () => ({ violations: [{ rule: 'W08 is never in a bundle', why: 'puts W08 in B02' }] }) });
    expect(await checkMerchantRules(strict.llm, proposal, s.snapshot(), '- W08 is never in a bundle', pass))
      .toMatchObject({ status: 'fail', violations: ['merchant rule "W08 is never in a bundle": puts W08 in B02'] });
    expect((await checkMerchantRules(stubModel({}).llm, proposal, s.snapshot(), '- a rule', pass)).status).toBe('needs_approval');
    expect(await checkMerchantRules(strict.llm, proposal, s.snapshot(), '', pass)).toEqual(pass);
  });
});

describe('the loop with a model, on the winter store', () => {
  const setup = (answers: Parameters<typeof stubModel>[0]) => {
    process.env.SHLOOP_THRESHOLD = '2';
    process.env.SHLOOP_STATE_DIR = '/nonexistent-shloop-test-state'; // read only: the pack's merchant-rules.md is used
    const emitted: { name: string; payload: unknown }[] = [];
    const bus = { emit: (name: string, payload: unknown) => emitted.push({ name, payload }) } as unknown as EventBus;
    const model = stubModel(answers);
    const agent = new AgentService(store(), bus, model.llm, new PackService());
    delete process.env.SHLOOP_THRESHOLD;
    delete process.env.SHLOOP_STATE_DIR;
    return { agent, emitted, asked: model.asked };
  };
  const swapW08 = (id: string, customer: string) => convo(id, customer, [
    ['customer', 'Legs Warm Set can change the ankle socks to knee-high ones?', 'B02'],
    ['staff', 'Sorry dear, the set only comes with ankle socks', 'B02'],
    ['customer', 'Aiya ok then', 'B02'],
  ]);
  const tagSwap = () => ({ tags: [{ productId: 'B02', topic: 'bundle_swap', confidence: 0.9 }] });

  it('a merchant rule steers the fix: no knee-high socks in a bundle, so the agent rewrites the description instead', async () => {
    const { agent, emitted, asked } = setup({
      tag: tagSwap,
      diagnose: () => ({ rootCause: 'Customers want knee-high socks in the set', reasoning: ['W08 may never be in a bundle (merchant rule)'], action: 'rewrite_description', productId: 'B02', productIds: [], why: 'swap is forbidden' }),
      propose: () => ({ description: 'Fleece-lined leggings with feet plus two pairs of ankle socks. Knee-high socks are sold on their own.', hypothesis: 'h' }),
      check: () => ({ violations: [] }),
    });
    await agent.receiveEnquiry(swapW08('eq_a', 'c1'));
    await agent.receiveEnquiry(swapW08('eq_b', 'c2'));
    await agent.settle();

    const diagnosePrompt = asked.find((a) => a.stage === 'diagnose')!.prompt;
    expect(diagnosePrompt).toContain('Knee-High Socks (W08) are never sold inside a bundle'); // data/packs/winter/merchant-rules.md
    expect(diagnosePrompt).toContain('staff (about B02): Sorry dear, the set only comes with ankle socks'); // the whole conversations
    expect(emitted.map((e) => e.name)).toContain(EVENTS.proposalValidated);
    const [{ proposal, plan, diagnosis }] = agent.listProposals();
    expect(plan).toMatchObject({ action: 'rewrite_description', productId: 'B02', by: 'llm' });
    expect(diagnosis?.evidence.length).toBeGreaterThan(0);
    expect(proposal.patches).toMatchObject([{ type: 'update_content', target: 'product:B02', payload: { field: 'description' } }]);
  });

  it('a fix that breaks a merchant rule is rejected, remembered, and the pair can trigger again', async () => {
    const { agent, emitted } = setup({
      tag: tagSwap,
      diagnose: () => ({ rootCause: 'r', action: 'add_swap_option', productId: 'B02', productIds: ['W08'], why: 'w' }),
      propose: () => ({ label: 'Swap the socks', swaps: [{ slot: 'socks_1', productIds: ['W08'] }] }),
      check: () => ({ violations: [{ rule: 'Knee-High Socks (W08) are never sold inside a bundle', why: 'offers W08 in B02' }] }),
    });
    await agent.receiveEnquiry(swapW08('eq_a', 'c1'));
    await agent.receiveEnquiry(swapW08('eq_b', 'c2'));
    await agent.settle();
    expect(emitted.map((e) => e.name)).toContain(EVENTS.proposalRejected);
    const [{ verdict, proposal }] = agent.listProposals();
    expect(verdict.status).toBe('fail');
    expect((proposal.patches[0].payload as { slots: { values: { id: string; surcharge: number }[] }[] }).slots[0].values[1]).toEqual({ id: 'W08', label: 'Thermal Knee-High Socks (1 pair)', surcharge: 5 });
    expect(agent.history()).toEqual([{ productId: 'B02', topic: 'bundle_swap', attempts: [expect.objectContaining({ outcome: 'rejected', experimentId: null })] }]);
    expect(agent.topics().find((t) => t.productId === 'B02')).toBeUndefined(); // counting starts again
  });

  it('one conversation can count towards several products', async () => {
    const { agent } = setup({
      tag: () => ({ tags: [{ productId: 'B02', topic: 'bundle_swap' }, { productId: 'W04', topic: 'product_description_misleading' }] }),
    });
    const r = await agent.receiveEnquiry(convo('eq_x', 'c9', [['customer', 'Legs set swap socks? and leggings size for 170cm?', null]]));
    expect(r.tags.map((t) => t.productId)).toEqual(['B02', 'W04']);
    expect(agent.topics().map((t) => `${t.productId}|${t.topic}|${t.customers}`).sort()).toEqual(['B02|bundle_swap|1', 'W04|product_description_misleading|1']);
  });

  it('conversations with the same words share one model call, each keeping its own message ids', async () => {
    const { agent, asked } = setup({ tag: () => ({ tags: [{ productId: 'W04', topic: 'product_description_misleading', messageId: 'q1_1' }] }) });
    const ask = (id: string, customer: string) => convo(id, customer, [['customer', "What size should I take in Fleece-lined Leggings? I'm usually an M.", 'W04']]);
    const [a, b] = await Promise.all([agent.receiveEnquiry(ask('q1', 'c1')), agent.receiveEnquiry(ask('q2', 'c2'))]);
    expect(asked.filter((x) => x.stage === 'tag')).toHaveLength(1);
    expect([a.tags[0].messageId, b.tags[0].messageId]).toEqual(['q1_1', 'q2_1']);
    expect(agent.topics()).toEqual([{ productId: 'W04', topic: 'product_description_misleading', customers: 2 }]);
  });

  it("starts from the pack's merchant-rules.md", () => {
    const { agent } = setup({});
    expect(agent.merchantRules()).toMatchObject({ file: null, markdown: expect.stringContaining('Knee-High Socks (W08)') });
  });
});

