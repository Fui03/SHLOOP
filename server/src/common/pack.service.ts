import { Injectable } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Loads one store pack from data/packs/<pack>/. Owner: Jing Min.
 * Reads a whitelist only. Never data/_truth/ (the answer key) or data/fixtures/.
 */
export const PACK_FILES = [
  'store', 'catalog', 'policies', 'rules', 'calendar', 'enquiries', 'signals',
  'events', 'orders', 'reviews', 'personas', 'heldout',
] as const;
export type PackFile = (typeof PACK_FILES)[number];

@Injectable()
export class PackService {
  readonly packName = process.env.SHLOOP_PACK ?? 'winter';
  readonly dir = path.resolve(process.env.SHLOOP_DATA_DIR ?? path.join(import.meta.dirname, '../../../data/packs'), this.packName);
  private cache = new Map<PackFile, unknown>();

  read<T = unknown>(file: PackFile): T {
    if (!this.cache.has(file)) {
      const p = path.join(this.dir, `${file}.json`);
      this.cache.set(file, fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
    }
    return this.cache.get(file) as T;
  }

  /** The merchant's rules for the agent, in markdown (`merchant-rules.md`), or '' when the pack has none. */
  merchantRules(): string {
    const p = path.join(this.dir, 'merchant-rules.md');
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  }
}
