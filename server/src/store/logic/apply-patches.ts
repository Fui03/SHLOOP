/**
 * Pure: apply patches to a StoreView and return a new one. Owner: Wing Yi.
 * Test cases: data/fixtures/patches/winter_*.json (each holds candidate patches).
 */
import type { FaqItem, InfoBlock, OptionGroup, Patch, Product, StoreView } from '../../contracts/index.js';

const clone = <T>(x: T): T => structuredClone(x);

function productOf(view: StoreView, target: Patch['target']): Product | undefined {
  if (!target.startsWith('product:')) return undefined;
  return view.products.find((p) => p.id === target.slice('product:'.length));
}

/** add_bundle payload (contracts: { id; name; items: { product_id; quantity }[]; price }), plus an optional description. */
interface BundlePayload { id: string; name: string; items: { product_id: string; quantity: number }[]; price: number; description?: string }

/** A new bundle as a product: one slot per unit (`<product>_<n>`), priced by the patch, like B01–B04 in the catalog. */
function bundleProduct(view: StoreView, b: BundlePayload): Product {
  const slots = b.items.flatMap(({ product_id, quantity }) =>
    Array.from({ length: quantity }, (_, i) => ({ slot: `${product_id.toLowerCase()}_${i + 1}`, product_id })));
  const separately = slots.reduce((s, x) => s + (view.products.find((p) => p.id === x.product_id)?.base_price ?? 0), 0);
  const names = b.items.map(({ product_id, quantity }) => `${quantity} × ${view.products.find((p) => p.id === product_id)?.name ?? product_id}`);
  return {
    id: b.id, slug: b.id.toLowerCase(), name: b.name, category: 'bundle', base_price: b.price, status: 'active',
    page: { title: b.name, description: b.description ?? `${names.join(' + ')}.`, option_groups: [], info_blocks: [], faq: [] },
    components: { kind: 'bundle', label: b.name, count: slots.length, slots, item_total_if_bought_separately: Math.round(separately * 100) / 100 },
    attributes: {},
  };
}

export function applyPatches(view: StoreView, patches: Patch[], versionId = view.versionId): StoreView {
  const next = clone(view);
  next.versionId = versionId;
  for (const patch of patches) {
    const product = productOf(next, patch.target);
    switch (patch.type) {
      case 'update_content': {
        const { field, value } = patch.payload as { field: 'name' | 'title' | 'subtitle' | 'description'; value: string };
        if (!product) break; // TODO(Wing Yi): store- and category-level content
        if (field === 'name') product.name = value;
        else product.page[field] = value;
        break;
      }
      case 'add_faq': {
        const faq = patch.payload as FaqItem;
        (product ? product.page.faq : next.storePage.faq).push(faq);
        break;
      }
      case 'add_info_block': {
        const block = patch.payload as InfoBlock;
        (product ? product.page.info_blocks : next.storePage.info_blocks).push(block);
        break;
      }
      case 'add_option_group': {
        if (!product) break;
        const group = patch.payload as OptionGroup;
        const groups = product.page.option_groups.filter((g) => g.id !== group.id); // same id replaces
        product.page.option_groups = [...groups, group];
        break;
      }
      case 'add_bundle': {
        const bundle = bundleProduct(next, patch.payload as BundlePayload);
        next.products = [...next.products.filter((p) => p.id !== bundle.id), bundle]; // same id replaces
        break;
      }
      case 'update_bundle_components':
        // TODO(Wing Yi): replace components
        break;
      case 'draft_policy':
        break; // never applied: goes to the merchant inbox
    }
  }
  return next;
}
