/**
 * Store domain types. Shapes follow data/SCHEMA.md so the dataset loads without a converter.
 * Owner: Wei Jin. Add fields; never rename (other modules depend on these names).
 * Money is RM as a number with 2 decimals, the same as data/.
 */

export type ProductId = string;
export type SourceRef = string; // "policy:<ID>" | "catalog:<PRODUCT_ID>[.<path>]" | "catalog:size_chart"

export interface FaqItem { id: string; q: string; a: string; sourceRefs: SourceRef[] }
export interface InfoBlock { id: string; title: string; rows?: { label: string; value: string }[]; text?: string; sourceRefs: SourceRef[] }
export interface Notice { id: string; text: string; sourceRefs: SourceRef[] }

export interface OptionValue { id: string; label?: string; surcharge?: number; price?: number; default?: boolean }
export interface OptionGroup {
  id: string;
  label: string;
  type: 'single' | 'slots';
  required: boolean;
  default?: string | string[] | null;
  values?: OptionValue[];
  slots?: { slot: string; default: string | null; values: OptionValue[] }[];
  count?: number;
  max_total_surcharge?: number;
}

export interface ProductPage {
  title: string;
  subtitle?: string;
  description: string;
  option_groups: OptionGroup[];
  info_blocks: InfoBlock[];
  faq: FaqItem[];
  notices?: Notice[];
}

/** Bundle contents (B01–B04). Single items have no components. */
export interface BundleComponents {
  kind: string;
  label: string;
  count: number;
  slots: { slot: string; product_id: ProductId; grade?: string; style?: string; colour?: string }[];
  item_total_if_bought_separately?: number;
}

export interface Product {
  id: ProductId;
  slug: string;
  name: string;
  category: string;
  base_price: number;
  status: 'active' | string;
  page: ProductPage;
  components?: BundleComponents;
  attributes: Record<string, unknown>;
  stock?: Record<string, unknown>; // inventory is treated as unlimited (team doc), kept for reference only
}

export interface Policy { id: string; title: string; text: string }

export interface Store {
  id: string;
  name: string;
  tagline?: string;
  city?: string;
  state?: string;
  currency: string;
}

/** Everything a shopper or the agent can see of the store at one version. */
export interface StoreView {
  versionId: string;
  store: Store;
  products: Product[];
  policies: Policy[];
  storePage: { faq: FaqItem[]; info_blocks: InfoBlock[]; notices?: Notice[] };
}

/** The seller's rules (data/packs/<pack>/rules.json). Kept loose; read the fields you need. */
export interface Rules {
  routing?: Record<string, string>;
  autonomy?: Record<string, unknown>;
  decision?: DecisionRule;
  option_rules?: Record<string, unknown>;
  claims?: unknown;
  [key: string]: unknown;
}

export interface DecisionRule {
  primary_metric?: string;
  promote?: { p_better_min: number };
  reject?: { p_worse_min: number };
  /** Overall false-win rate for "promote" (default 0.05 = 95% confidence), split across the test's looks. */
  alpha?: number;
  [key: string]: unknown;
}

// ───────────── patches: the only way the agent changes the store ─────────────

export type PatchType =
  | 'update_content'
  | 'add_info_block'
  | 'add_faq'
  | 'add_option_group'
  | 'add_bundle'
  | 'update_bundle_components'
  | 'draft_policy';

export type PatchTarget = 'store' | `product:${string}` | `category:${string}`;

export interface Patch {
  id: string;
  type: PatchType;
  target: PatchTarget;
  /**
   * update_content: { field: 'name'|'title'|'subtitle'|'description'; value: string }
   * add_info_block: InfoBlock · add_faq: FaqItem · add_option_group: OptionGroup
   * add_bundle: { id; name; items: { product_id; quantity }[]; price }
   * update_bundle_components: BundleComponents
   * draft_policy: { title; text } (goes to the merchant inbox, never applied by itself)
   */
  payload: unknown;
  sourceRefs: SourceRef[];
}

export interface StoreVersion {
  id: string;
  parentId: string | null;
  createdAt: string;
  patches: Patch[];
  reason: string; // e.g. "experiment exp_001 promoted"
}
