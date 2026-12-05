import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { LlmService } from '../src/common/llm.service.js';

/** Boots the whole app and runs the live A/B flow end to end. Owner: Jing Min. */
describe('live A/B flow (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<INestApplication['getHttpServer']>;

  beforeAll(async () => {
    process.env.SHLOOP_THRESHOLD = '3'; // distinct customers before the agent proposes
    process.env.SHLOOP_BUYERS_PER_ARM = '12'; // finished buyers per arm before evaluating
    process.env.SHLOOP_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shloop-e2e-'));
    // never the network in tests, even if SOCLAAS_API_KEY is set in the shell: the page judge falls back to keywords
    const noModel = { enabled: false, model: 'none', chat: async () => { throw new Error('no model in tests'); } };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(LlmService).useValue(noModel).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = app.getHttpServer();
  });
  afterAll(async () => {
    await app.close();
    fs.rmSync(process.env.SHLOOP_STATE_DIR!, { recursive: true, force: true });
  });

  const shopper = (buyerId: string, pairId: string, experimentId: string | null, arm: 'A' | 'B' | null, end: 'buy' | 'leave' | 'ask') => {
    const base = { sessionId: `s_${buyerId}`, personaId: 'unsure_buyer', buyerId, pairId, experimentId, arm, productId: 'W04', source: 'simulator' };
    return [
      { ...base, type: 'view', value: 0 },
      ...(end === 'ask' ? [{ ...base, type: 'ask', value: 0, text: "The description of Fleece-lined Leggings doesn't say how it fits" }] : []),
      end === 'buy' ? { ...base, type: 'buy', value: 49 } : { ...base, type: 'leave', value: 0, reason: 'unclear:product_info' },
    ];
  };

  it('serves the store and the overview', async () => {
    await request(http).get('/api/store/products/W04').expect(200);
    await request(http).get('/api/analytics/overview').expect(200);
  });

  it('the dashboard reads the same events table through /api/analytics/events', async () => {
    const one = { sessionId: 's_z', personaId: 'window_shopper', buyerId: 'z1', experimentId: null, arm: null, type: 'view', productId: 'B01', value: 0 };
    await request(http).post('/api/tracking/events').send(one).expect(200);
    const viaTracking = (await request(http).get('/api/tracking/events?buyerId=z1').expect(200)).body;
    const viaAnalytics = (await request(http).get('/api/analytics/events?buyerId=z1').expect(200)).body;
    expect(viaAnalytics).toEqual(viaTracking);
    expect(viaAnalytics).toHaveLength(1);
  });

  let experimentId = '';

  it('1. shoppers’ questions reach the agent, and the loop stops once the A/B test is set up', async () => {
    const events = ['q1', 'q2', 'q3'].flatMap((id) => shopper(id, id, null, null, 'ask'));
    await request(http).post('/api/tracking/events').send({ events }).expect(200);

    const [exp] = (await request(http).get('/api/experiments').expect(200)).body;
    expect(exp).toMatchObject({ status: 'running', targets: ['W04'], threshold: 12, buyersPerArm: { A: 0, B: 0 } });
    expect(exp.result).toBeNull();
    experimentId = exp.id;

    const names = (await request(http).get('/api/events').expect(200)).body.map((e: { name: string }) => e.name);
    expect(names.filter((n: string) => !n.startsWith('tracking.') && n !== 'agent.message.tagged')).toEqual([
      'agent.trigger.reached', 'agent.proposal.validated', 'abtest.experiment.started',
    ]);
  });

  it('2. arm B shows the change, arm A does not', async () => {
    const w04 = async (arm: string) =>
      (await request(http).get(`/api/experiments/${experimentId}/store?arm=${arm}`).expect(200)).body.products.find((p: { id: string }) => p.id === 'W04').page;
    const [a, b] = [await w04('A'), await w04('B')];
    // no model in tests: the agent rewrites the description by adding the catalog's own facts (fit, sizing, care…)
    expect(b.description).not.toBe(a.description);
    expect(b.description.startsWith(a.description)).toBe(true);
    expect(b.description).toMatch(/Sizing:/);
    expect(b.faq).toHaveLength(0);
  });

  it("2b. the simulator asks whether a page's name + description answers a shopper's need: arm B's new description does", async () => {
    const check = async (arm: 'A' | 'B') =>
      (await request(http).post('/api/experiments/page-answers')
        .send({ experimentId, arm, checks: [{ productId: 'W04', need: 'size' }] }).expect(201)).body.answers[0];
    expect(await check('A')).toMatchObject({ productId: 'W04', need: 'size', answered: false, by: 'keywords' });
    expect(await check('B')).toMatchObject({ answered: true, by: 'keywords' });
    await request(http).post('/api/experiments/page-answers').send({ checks: [{ productId: 'W04', need: 'colour' }] }).expect(400);
  });

  it('3. the server splits twins across the arms and keeps shoppers off other pages out of the test', async () => {
    const res = await request(http).post('/api/experiments/assign').send({
      buyers: [
        { buyerId: 't1', pairId: 't1', productId: 'W04' },
        { buyerId: 't1_twin', pairId: 't1', productId: 'W04' },
        { buyerId: 'other', productId: 'B01' },
      ],
    }).expect(201);
    const [a, b, other] = res.body.assignments;
    expect(a.experimentId).toBe(experimentId);
    expect(new Set([a.arm, b.arm])).toEqual(new Set(['A', 'B']));
    expect(other).toEqual({ buyerId: 'other', experimentId: null, arm: null });
  });

  // A description fix is a clarity test: judged on how many shoppers still need to ask. Arm A's page doesn't answer the
  // fit question, so A's non-buyers ask; arm B's description answers it, so B's just leave or buy.
  const outcome = (arm: 'A' | 'B', i: number) => (arm === 'B' ? (i < 10 ? 'buy' : 'leave') : i < 2 ? 'buy' : 'ask');

  it('4. at the threshold it evaluates, promotes the winner and the store goes live with it', async () => {
    const pairs = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const { body } = await request(http).post('/api/experiments/assign')
      .send({ buyers: pairs.flatMap((p) => [{ buyerId: p, pairId: p, productId: 'W04' }, { buyerId: `${p}_twin`, pairId: p, productId: 'W04' }]) });
    const events = body.assignments.flatMap((x: { buyerId: string; arm: 'A' | 'B' }) => {
      const i = Number(x.buyerId.slice(1).split('_')[0]);
      return shopper(x.buyerId, x.buyerId.split('_')[0], experimentId, x.arm, outcome(x.arm, i)); // A: 10 of 12 ask · B: none
    });
    await request(http).post('/api/tracking/events').send({ events }).expect(200);

    const exp = (await request(http).get(`/api/experiments/${experimentId}`).expect(200)).body;
    expect(exp.status).toBe('promoted');
    expect(exp.buyersPerArm).toEqual({ A: 12, B: 12 });
    expect(exp.result.paired).toMatchObject({ pairs: 12, bOnly: 8, aOnly: 0 });
    expect(exp).toMatchObject({ kind: 'clarity', result: { primary: 'question_rate' }, decision: { outcome: 'promote', alpha: 0.025 } });
    expect(exp.result.tests.question_rate).toMatchObject({ method: 'mcnemar_exact', discordant: { bWins: 10, aWins: 0 } });

    const w04 = (await request(http).get('/api/store/products/W04').expect(200)).body;
    expect(w04.page.description).toMatch(/Sizing:/); // arm B's description is live
    const names = (await request(http).get('/api/events').expect(200)).body.map((e: { name: string }) => e.name)
      .filter((n: string) => n !== 'agent.message.tagged' && !n.startsWith('tracking.')); // tagging is async: its events may come later
    expect(names.slice(-3)).toEqual(['abtest.experiment.evaluated', 'abtest.experiment.decided', 'store.version.created']);
  });

  it('5. questions during a test are held; if buyers still ask after the fix goes live, a new loop starts and knows the earlier attempt', async () => {
    // a second test on W04, started by 3 more live questions
    await request(http).post('/api/tracking/events').send({ events: ['r1', 'r2', 'r3'].flatMap((id) => shopper(id, id, null, null, 'ask')) });
    const second = (await request(http).get('/api/experiments').expect(200)).body.at(-1);
    expect(second).toMatchObject({ status: 'running', targets: ['W04'] });
    const countW04 = async () =>
      (await request(http).get('/api/agent/topics').expect(200)).body.find((t: { productId: string }) => t.productId === 'W04').customers;
    const before = await countW04();

    // arm-B shoppers still ask during the test: kept, but not counted yet
    await request(http).post('/api/tracking/events').send({ events: ['x1', 'x2', 'x3'].flatMap((id) => shopper(id, id, second.id, 'B', 'ask')) });
    expect(await countW04()).toBe(before);

    // finish the test with B ahead → promoted → the 3 arm-B questions now count → a third loop, attempt 2
    const pairs = Array.from({ length: 12 }, (_, i) => `n${i}`);
    const { body } = await request(http).post('/api/experiments/assign')
      .send({ buyers: pairs.flatMap((p) => [{ buyerId: p, pairId: p, productId: 'W04' }, { buyerId: `${p}_twin`, pairId: p, productId: 'W04' }]) });
    const events = body.assignments.flatMap((x: { buyerId: string; arm: 'A' | 'B' }) => {
      const i = Number(x.buyerId.slice(1).split('_')[0]);
      return shopper(x.buyerId, x.buyerId.split('_')[0], second.id, x.arm, outcome(x.arm, i));
    });
    await request(http).post('/api/tracking/events').send({ events });

    const all = (await request(http).get('/api/experiments').expect(200)).body;
    expect(all.find((e: { id: string }) => e.id === second.id).status).toBe('promoted');
    const third = all.at(-1);
    expect(third.id).not.toBe(second.id);
    expect(third.proposal.id).toMatch(/_3$/); // third attempt for W04 · product_description_misleading
    // the store makes the promoted version live before the agent starts the next test, so that test copies it
    const live = (await request(http).get('/api/store').expect(200)).body.versionId;
    expect(live).not.toBe(second.controlVersionId);
    expect(third.controlVersionId).toBe(live);
    const history = (await request(http).get('/api/agent/history').expect(200)).body;
    expect(history).toEqual([{
      productId: 'W04', topic: 'product_description_misleading',
      attempts: [expect.objectContaining({ experimentId, outcome: 'promote' }), expect.objectContaining({ experimentId: second.id, outcome: 'promote' })],
    }]);
  });
});
