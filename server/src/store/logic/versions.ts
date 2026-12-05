import type { StoreVersion } from '../../contracts/index.js';

/**
 * The versions to replay on the base store to rebuild `versionId`, oldest first: that version and its parents back
 * to v0 (the base, which has no entry). `[]` for v0; null when the id, or a parent on the way, isn't in the history.
 */
export function versionChain(history: StoreVersion[], versionId: string): StoreVersion[] | null {
  const byId = new Map(history.map((v) => [v.id, v]));
  const chain: StoreVersion[] = [];
  for (let id: string | null = versionId; id && id !== 'v0'; ) {
    const v = byId.get(id);
    if (!v || chain.includes(v)) return null; // unknown, or a loop
    chain.unshift(v);
    id = v.parentId;
  }
  return chain;
}
