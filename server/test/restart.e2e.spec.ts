import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';

/**
 * Experiments live in memory but the events table is kept on disk. After a restart, a new test must not count the
 * shoppers of a test from the previous run. (Seen on 4 Dec: ids restarted at exp_001 and the first new test was
 * promoted at once with the old run's 111 / 109 shoppers.) Owner: Jing Min.
 */
describe('A/B test after a server restart (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<INestApplication['getHttpServer']>;
  let dir: string;
  let oldIds: string[];

  const finished = (experimentId: string, arm: 'A' | 'B', i: number, bought: boolean) => {
    const base = { sessionId: `old_${experimentId}_${arm}_${i}`, personaId: 'simple_buyer', buyerId: `old_${arm}_${i}`, experimentId, arm, productId: 'W04' };
    return [
      { ...base, id: `${base.sessionId}_0`, type: 'view', value: 0, at: '2026-12-04T08:00:00.000Z' },
      { ...base, id: `${base.sessionId}_1`, type: bought ? 'buy' : 'leave', value: bought ? 49 : 0, at: '2026-12-04T08:00:01.000Z' },
    ];
  };

  beforeAll(async () => {
    // a previous run left 40 finished shoppers per arm on disk, under the ids the old scheme and a previous boot would use
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shloop-restart-'));
    oldIds = ['exp_001', 'exp_aaaaaa_001'];
    const rows = oldIds.flatMap((id) =>
      Array.from({ length: 40 }, (_, i) => [...finished(id, 'A', i, i < 4), ...finished(id, 'B', i, i < 30)]).flat(),
    );
    fs.writeFileSync(path.join(dir, 'shop-events.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    process.env.SHLOOP_STATE_DIR = dir;
    process.env.SHLOOP_THRESHOLD = '3';
    process.env.SHLOOP_BUYERS_PER_ARM = '12';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = app.getHttpServer();
  });
  afterAll(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the old events are still in the table after the restart', async () => {
    const summary = (await request(http).get('/api/tracking/summary').expect(200)).body;
    expect(summary.events).toBe(2 * 40 * 2 * 2);
  });

  it('a new test gets an id no earlier run used, and starts from zero shoppers', async () => {
    const ask = (id: string) => [
      { sessionId: `s_${id}`, personaId: 'unsure_buyer', buyerId: id, experimentId: null, arm: null, productId: 'W04', type: 'ask', value: 0, text: "The description doesn't say how it fits" },
      { sessionId: `s_${id}`, personaId: 'unsure_buyer', buyerId: id, experimentId: null, arm: null, productId: 'W04', type: 'leave', value: 0 },
    ];
    await request(http).post('/api/tracking/events').send({ events: ['q1', 'q2', 'q3'].flatMap(ask) }).expect(200);

    const [created] = (await request(http).get('/api/experiments').expect(200)).body;
    expect(created.id).toMatch(/^exp_[0-9a-f]{6}_001$/);
    expect(oldIds).not.toContain(created.id);

    // one shopper in the new test finishes: this recount is when the old bug evaluated the test on the old shoppers
    const { body } = await request(http).post('/api/experiments/assign').send({ buyers: [{ buyerId: 'n1', productId: 'W04' }] }).expect(201);
    const { experimentId, arm } = body.assignments[0];
    expect(experimentId).toBe(created.id);
    await request(http).post('/api/tracking/events').send({ events: [
      { sessionId: 's_n1', personaId: 'simple_buyer', buyerId: 'n1', experimentId, arm, productId: 'W04', type: 'view', value: 0 },
      { sessionId: 's_n1', personaId: 'simple_buyer', buyerId: 'n1', experimentId, arm, productId: 'W04', type: 'leave', value: 0 },
    ] }).expect(200);

    const exp = (await request(http).get(`/api/experiments/${created.id}`).expect(200)).body;
    expect(exp).toMatchObject({ status: 'running', evaluations: 0, result: null });
    expect(exp.buyersPerArm.A + exp.buyersPerArm.B).toBe(1); // only the new shopper, none of the 160 old ones
  });
});
