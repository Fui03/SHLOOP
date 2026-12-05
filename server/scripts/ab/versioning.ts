/**
 * Versioning check: promoted tests stack up as store versions, a failed test leaves the store alone, and a rollback
 * takes the store back so the next test builds on the version rolled back to. Owner: Jing Min.
 *
 *   1. promote   a new bundle B05 (scenario 3)                  → v1, built on v0
 *   2. promote   a sock swap on B02 (scenario 4)                → v2, built on v1; its arm A already shows B05
 *   3. fail      an FAQ on W03 (shoppers don't read FAQs)       → held: no new version, live stays v2
 *   4. roll back to v1                                          → live is v1 again: B05 kept, the B02 swap gone
 *   5. continue  W01's description (scenario 2)                 → arm A is v1; promoted → v3, built on v1, no swap
 * After every decided test it also checks that a test the agent starts on its own starts from the live store.
 *
 * Needs a fresh server (live v0, no versions, no tests): tests and versions live in its memory.
 * Run: npm run ab:versions [-- --api http://localhost:3000]. Exits 1 if any check fails.
 */
import type { Experiment, StoreVersion, StoreView } from '../../src/contracts/index.js';
import { createTraffic } from '../lib/traffic.js';
import { productIn, runScenario, type Scenario } from './run-scenario.js';
import { scenario as bundle } from './3-create-bundle.js';
import { scenario as swap } from './4-swap-option.js';
import { scenario as description } from './2-product-description.js';

const argv = process.argv.slice(2);
const i = argv.indexOf('--api');
const api = (i >= 0 ? argv[i + 1] : undefined) ?? process.env.SHLOOP_API ?? 'http://localhost:3000';
const traffic = createTraffic(api);

// test 3: an FAQ that is true (W03 is sized like W01, data/packs/winter/catalog.json) but that no shopper reads, so
// both arms show the same name and description, the twins act the same, and the test can only end held
const faq: Scenario = {
  title: '3. A change that fails (FAQ on W03)',
  story: 'W03 gains an FAQ on sizing. Shoppers read only the name and description, so both arms look the same to '
    + 'them. Expect no difference, the test held at 200 pairs, and the live store unchanged.',
  product: 'W03',
  seed: 7,
  patches: [{
    id: 'patch_demo_W03_faq', type: 'add_faq', target: 'product:W03', sourceRefs: ['catalog:W03.size_rule', 'catalog:W01.size_rule'],
    payload: { id: 'faq_demo_W03_size', q: 'Which size should I take?', a: 'Your usual size for a snug fit, as for our Thermal Crew Top.', sourceRefs: ['catalog:W03.size_rule'] },
  }],
  show: (view) => [`FAQ entries on W03: ${productIn(view, 'W03')?.page.faq.length ?? 0} (shoppers don't read them)`],
};

const SWAP = 'socks';
const hasBundle = (v: StoreView) => v.products.some((p) => p.id === 'B05');
const hasSwap = (v: StoreView) => !!productIn(v, 'B02')?.page.option_groups.some((g) => g.id === SWAP);
const newDescription = (description.patches[0].payload as { value: string }).value;

const results: boolean[] = [];
function check(what: string, ok: boolean, got?: unknown): void {
  results.push(ok);
  console.log(`   ${ok ? '✓' : '✗'} ${what}${ok || got === undefined ? '' : `   (got ${JSON.stringify(got)})`}`);
}
const versions = () => traffic.call<StoreVersion[]>('/store/versions');
const armA = (e: Experiment) => traffic.call<StoreView>(`/experiments/${e.id}/store?arm=A`);

/**
 * Tests the agent started on its own from the questions asked during `exp`. Questions from a test's shoppers are held
 * until it ends, so these start only after it, from the store as it is after the decision.
 */
const seen = new Set<string>();
async function followUps(exp: Experiment, live: string): Promise<void> {
  for (const e of await traffic.call<Experiment[]>('/experiments')) {
    if (seen.has(e.id) || e.proposal.diagnosisId === 'manual' || e.status === 'queued') continue;
    seen.add(e.id);
    const what = `the agent's own test ${e.id} on ${e.targets?.join(',')}`;
    check(`${what} started after ${exp.id} ended, not during it`, !!exp.finishedAt && e.startedAt >= exp.finishedAt, e.startedAt);
    check(`${what} starts from the live ${live}`, e.controlVersionId === live, e.controlVersionId);
  }
}

/** Run a test that should be promoted, then check the version it made. */
async function promote(s: Scenario, base: string, expected: string, stays: (v: StoreView) => [string, boolean][]): Promise<Experiment> {
  const before = (await versions()).map((v) => v.id);
  const exp = await runScenario(s);
  console.log(`   Versioning checks:`);
  check(`the test started from the live store ${base}`, exp.controlVersionId === base, exp.controlVersionId);
  check('the test was promoted', exp.status === 'promoted', exp.status);
  if (exp.status !== 'promoted') return exp;
  const all = await versions();
  const made = all.filter((v) => !before.includes(v.id));
  check('exactly one new version', made.length === 1, made.map((v) => v.id));
  const v = made[0];
  if (!v) return exp;
  check(`it is ${expected}, a new id`, v.id === expected && !before.includes(v.id), v.id);
  check(`it is built on ${base}`, v.parentId === base, v.parentId);
  check(`its reason names ${exp.id}`, v.reason.includes(exp.id), v.reason);
  check("it holds the test's patches", JSON.stringify(v.patches) === JSON.stringify(s.patches));
  const live = await traffic.loadStore();
  check(`the live store is ${expected}`, live.versionId === expected, live.versionId);
  for (const [what, ok] of stays(live)) check(what, ok);
  await followUps(exp, expected);
  return exp;
}

async function run(): Promise<void> {
  console.log(`\n━━ Versioning check against ${api} ━━`);
  const start = await traffic.loadStore().catch(() => { throw new Error(`no API at ${api}: start it with npm run dev`); });
  const tests = await traffic.call<Experiment[]>('/experiments');
  const history = await versions();
  if (start.versionId !== 'v0' || history.length || tests.length) {
    throw new Error(`this check needs a fresh server, but it is at ${start.versionId} with ${history.length} versions and ${tests.length} tests.\n`
      + '  Restart it (Ctrl+C in the npm run dev terminal, then npm run dev), or point --api at a fresh one.');
  }
  check('a fresh server starts at v0 with no B05 and no sock swap', !hasBundle(start) && !hasSwap(start));

  // 1 + 2: two promotions stack up
  await promote(bundle, 'v0', 'v1', (v) => [['the live store has the bundle B05', hasBundle(v)]]);
  const second = await promote(swap, 'v1', 'v2', (v) => [
    ['the live store keeps B05 from v1', hasBundle(v)],
    ['the live store has the B02 sock swap', hasSwap(v)],
  ]);
  check("the swap test's arm A already showed B05 (it copied v1)", hasBundle(await armA(second)));

  // 3: a test that fails changes nothing
  const before = await versions();
  const failed = await runScenario(faq);
  console.log(`   Versioning checks:`);
  check('the test ended without promoting', ['held', 'demoted'].includes(failed.status), failed.status);
  check('no new version', (await versions()).length === before.length, (await versions()).map((v) => v.id));
  const afterFail = await traffic.loadStore();
  check('the live store is still v2', afterFail.versionId === 'v2', afterFail.versionId);
  check('the live W03 has no new FAQ', (productIn(afterFail, 'W03')?.page.faq.length ?? 0) === (productIn(start, 'W03')?.page.faq.length ?? 0));
  await followUps(failed, afterFail.versionId);

  // 4: roll back to v1
  console.log('\n━━ 4. Roll back to v1 ━━\nUndo the sock swap (v2). The bundle from v1 stays.\n   Versioning checks:');
  const back = await traffic.call<StoreView>('/store/versions/v1/rollback', {});
  check('the rollback answers with v1', back.versionId === 'v1', back.versionId);
  const rolled = await traffic.loadStore();
  check('the live store is v1', rolled.versionId === 'v1', rolled.versionId);
  check('the live store keeps the bundle B05', hasBundle(rolled));
  check('the live store no longer has the B02 sock swap', !hasSwap(rolled));
  const kept = (await versions()).map((v) => v.id);
  check('the version history still lists v1 and v2', kept.includes('v1') && kept.includes('v2'), kept);
  const bad = await fetch(`${api}/api/store/versions/v99/rollback`, { method: 'POST' });
  check('a rollback to a version that does not exist is refused', !bad.ok, bad.status);

  // 5: the next test builds on v1, not on the rolled-back v2
  const next = await promote(description, 'v1', 'v3', (v) => [
    ['the live store keeps B05', hasBundle(v)],
    ['the live store has no sock swap (v2 stays rolled back)', !hasSwap(v)],
    ["the live W01 shows the new description", productIn(v, 'W01')?.page.description === newDescription],
  ]);
  const a = await armA(next);
  check("the description test's arm A had B05 and no sock swap (it copied v1)", hasBundle(a) && !hasSwap(a));

  const failedChecks = results.filter((ok) => !ok).length;
  const chain = (await versions()).map((v) => `${v.id} ← ${v.parentId}`).join(' · ');
  console.log(`\n━━ ${failedChecks ? `✗ ${failedChecks} of ${results.length} checks failed` : `✓ all ${results.length} checks passed`} ━━\nVersions: ${chain || 'none'}\n`);
  process.exit(failedChecks ? 1 : 0);
}

run().catch((e: unknown) => {
  console.error(`\n✗ ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
