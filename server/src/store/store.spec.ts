import storeView from '../contracts/fixtures/store-view.json' with { type: 'json' };
import proposal from '../contracts/fixtures/proposal.json' with { type: 'json' };
import type { Patch, StoreView } from '../contracts/index.js';
import catalog from '../../../data/packs/winter/catalog.json' with { type: 'json' };
import type { PackService } from '../common/pack.service.js';
import { applyPatches } from './logic/apply-patches.js';
import { versionChain } from './logic/versions.js';
import { StoreService } from './store.service.js';

describe('applyPatches', () => {
  const view = storeView as unknown as StoreView;

  it('adds an option group to the target product without touching the input', () => {
    const next = applyPatches(view, proposal.patches as Patch[], 'v1');
    const b01 = next.products.find((p) => p.id === 'B01')!;
    expect(b01.page.option_groups.map((g) => g.id)).toContain('colour');
    expect(view.products.find((p) => p.id === 'B01')!.page.option_groups.map((g) => g.id)).not.toContain('colour');
    expect(next.versionId).toBe('v1');
  });

  it('updates product content', () => {
    const next = applyPatches(view, [
      { id: 'p1', type: 'update_content', target: 'product:W01', payload: { field: 'description', value: 'New text' }, sourceRefs: [] },
    ]);
    expect(next.products.find((p) => p.id === 'W01')!.page.description).toBe('New text');
  });

  it('adds a bundle as a product with one slot per unit, priced by the patch', () => {
    const items = view.products.filter((p) => !p.components).slice(0, 2);
    const next = applyPatches(view, [{
      id: 'p2', type: 'add_bundle', target: 'store', sourceRefs: [],
      payload: { id: 'B99', name: 'Test Pair', items: [{ product_id: items[0].id, quantity: 1 }, { product_id: items[1].id, quantity: 2 }], price: 50 },
    }]);
    const b99 = next.products.find((p) => p.id === 'B99')!;
    expect(b99).toMatchObject({ name: 'Test Pair', base_price: 50, category: 'bundle' });
    expect(b99.components!.slots.map((s) => s.product_id)).toEqual([items[0].id, items[1].id, items[1].id]);
    expect(b99.components!.item_total_if_bought_separately).toBe(items[0].base_price + 2 * items[1].base_price);
    expect(view.products.find((p) => p.id === 'B99')).toBeUndefined(); // input untouched
  });

  it.todo('passes every data/fixtures/patches/winter_* case');
});

describe('store versions', () => {
  const pack = { read: (name: string) => (name === 'catalog' ? structuredClone(catalog) : null) } as unknown as PackService;
  const describeW01 = (id: string, value: string): Patch => ({ id, type: 'update_content', target: 'product:W01', payload: { field: 'description', value }, sourceRefs: [] });
  const nameW04 = (id: string, value: string): Patch => ({ id, type: 'update_content', target: 'product:W04', payload: { field: 'name', value }, sourceRefs: [] });
  const page = (s: StoreService, id: string) => s.snapshot().products.find((p) => p.id === id)!;

  it('each promotion builds on the live version', () => {
    const store = new StoreService(pack);
    store.apply([describeW01('a', 'one')], 'first');
    store.apply([nameW04('b', 'two')], 'second');
    expect(store.versions().map((v) => [v.id, v.parentId])).toEqual([['v1', 'v0'], ['v2', 'v1']]);
    expect(page(store, 'W01').page.description).toBe('one');
    expect(page(store, 'W04').name).toBe('two');
  });

  it('a rollback rebuilds that version, and the next promotion builds on it with a new id', () => {
    const store = new StoreService(pack);
    const original = page(store, 'W04').name;
    store.apply([describeW01('a', 'one')], 'first');
    store.apply([nameW04('b', 'two')], 'second');

    const back = store.rollback('v1');
    expect(back.versionId).toBe('v1');
    expect(page(store, 'W01').page.description).toBe('one'); // v1 kept
    expect(page(store, 'W04').name).toBe(original); // v2 undone
    expect(store.versions().map((v) => v.id)).toEqual(['v1', 'v2']); // history kept

    const v3 = store.apply([describeW01('c', 'three')], 'third');
    expect([v3.id, v3.parentId]).toEqual(['v3', 'v1']);
    expect(page(store, 'W04').name).toBe(original); // v2 stays undone

    store.rollback('v2'); // forward again, along v2's own line
    expect(store.snapshot().versionId).toBe('v2');
    expect([page(store, 'W01').page.description, page(store, 'W04').name]).toEqual(['one', 'two']);
    expect(store.rollback('v0').versionId).toBe('v0');
    expect(page(store, 'W01').page.description).toBe(catalog.products.find((p) => p.id === 'W01')!.page.description);
  });

  it('refuses a version that does not exist, and leaves the store as it was', () => {
    const store = new StoreService(pack);
    store.apply([describeW01('a', 'one')], 'first');
    expect(() => store.rollback('v99')).toThrow(/no store version v99/);
    expect(store.snapshot().versionId).toBe('v1');
  });

  it('versionChain: the versions to replay, oldest first', () => {
    const v = (id: string, parentId: string | null) => ({ id, parentId, createdAt: '', patches: [], reason: '' });
    const history = [v('v1', 'v0'), v('v2', 'v1'), v('v3', 'v1')];
    expect(versionChain(history, 'v0')).toEqual([]);
    expect(versionChain(history, 'v3')!.map((x) => x.id)).toEqual(['v1', 'v3']);
    expect(versionChain(history, 'v9')).toBeNull();
    expect(versionChain([v('v1', 'v2'), v('v2', 'v1')], 'v1')).toBeNull(); // a loop
  });
});
