import { Injectable, NotFoundException } from '@nestjs/common';
import { PackService } from '../common/pack.service.js';
import { Patch, Policy, Product, Rules, StoreApi, StoreVersion, StoreView } from '../contracts/index.js';
import { applyPatches } from './logic/apply-patches.js';
import { versionChain } from './logic/versions.js';

/**
 * The real store, loaded from the data pack; versions kept in memory. Owner: Wing Yi.
 * Not wired yet: StoreModule still provides FakeStoreApi. Switch in store.module.ts when ready.
 */
@Injectable()
export class StoreService extends StoreApi {
  private base: StoreView;
  private live: StoreView;
  private history: StoreVersion[] = [];

  constructor(private readonly pack: PackService) {
    super();
    const store = pack.read<{ id: string; name: string; tagline?: string; city?: string; state?: string; currency?: string }>('store');
    const catalog = pack.read<{ products: Product[]; store_page?: StoreView['storePage'] }>('catalog');
    const policies = pack.read<{ policies: Policy[] }>('policies');
    this.base = {
      versionId: 'v0',
      store: { id: store?.id ?? 'unknown', name: store?.name ?? 'Unknown store', tagline: store?.tagline, city: store?.city, state: store?.state, currency: store?.currency ?? 'MYR' },
      products: catalog?.products ?? [],
      policies: (policies?.policies ?? []).map(({ id, title, text }) => ({ id, title, text })),
      storePage: { faq: catalog?.store_page?.faq ?? [], info_blocks: catalog?.store_page?.info_blocks ?? [], notices: catalog?.store_page?.notices ?? [] },
    };
    this.live = this.base;
  }

  snapshot(): StoreView {
    return structuredClone(this.live);
  }

  preview(patches: Patch[]): StoreView {
    return applyPatches(this.live, patches, `${this.live.versionId}+preview`);
  }

  apply(patches: Patch[], reason: string): StoreVersion {
    const version: StoreVersion = { id: `v${this.history.length + 1}`, parentId: this.live.versionId, createdAt: new Date().toISOString(), patches, reason };
    this.live = applyPatches(this.live, patches, version.id);
    this.history.push(version);
    return version;
  }

  /**
   * Make an earlier version live again: rebuilt from the base by replaying the patches of that version and its
   * parents, oldest first. Versions after it stay in the history; the next promotion is built on this one.
   */
  rollback(versionId: string): StoreView {
    const chain = versionChain(this.history, versionId);
    if (!chain) throw new NotFoundException(`no store version ${versionId}`);
    this.live = chain.reduce((view, v) => applyPatches(view, v.patches, v.id), this.base);
    return this.snapshot();
  }

  versions(): StoreVersion[] {
    return structuredClone(this.history);
  }

  rules(): Rules {
    return this.pack.read<Rules>('rules') ?? {};
  }
}
