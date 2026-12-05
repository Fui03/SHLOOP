import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { TrackingService } from './tracking.service.js';

describe('TrackingService (events table)', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shloop-tracking-'));
    process.env.SHLOOP_STATE_DIR = dir;
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const ev = (type: string, extra = {}) => ({ sessionId: 's1', personaId: 'simple_buyer', buyerId: 'b1', experimentId: null, arm: null, type, productId: 'W04', value: 0, ...extra }) as never;

  it('appends valid events to the jsonl file and rejects bad ones', () => {
    const t = new TrackingService();
    const { accepted, rejected } = t.append([ev('view'), ev('click'), ev('teleport'), ev('buy')]);
    expect(accepted).toHaveLength(2);
    expect(rejected.map((r) => r.index)).toEqual([2, 3]); // unknown type; buy without value
    const lines = fs.readFileSync(t.file, 'utf8').trim().split('\n');
    expect(lines.map((l) => JSON.parse(l).type)).toEqual(['view', 'click']);
    expect(JSON.parse(lines[0]).id).toBeTruthy();
  });

  it('keeps working if the state folder is deleted while running', () => {
    const t = new TrackingService();
    fs.rmSync(dir, { recursive: true, force: true });
    expect(t.append([ev('view')]).accepted).toHaveLength(1);
    expect(fs.existsSync(t.file)).toBe(true);
    expect(t.clear()).toBe(1);
  });

  it('reloads the table from the file after a restart, and filters', () => {
    new TrackingService().append([ev('view', { arm: 'A', experimentId: 'e1' }), ev('buy', { arm: 'B', experimentId: 'e1', value: 49 })]);
    const again = new TrackingService();
    expect(again.list()).toHaveLength(2);
    expect(again.list({ arm: 'B' }).map((e) => e.type)).toEqual(['buy']);
    expect(again.summary('e1').byArm).toEqual({ A: { view: 1 }, B: { buy: 1 } });
  });
});
