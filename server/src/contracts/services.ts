/**
 * Cross-module service tokens. Owner: Wei Jin.
 *
 * Each abstract class is a Nest injection token. A module that needs the store injects `StoreApi`;
 * StoreModule decides whether that is `FakeStoreApi` (from ./fakes) or the real `StoreService`.
 * Swapping the fake for the real one is a one-line change inside the owner's own *.module.ts.
 */
import type { Patch, Rules, StoreVersion, StoreView } from './domain.js';
import type {
  Arm, ArmMetrics, CompareOptions, Comparison, Decision, DecideOptions, ShopEvent, ShopEventFilter, ShopEventInput,
} from './experiment.js';
import type { Overview } from './analytics.js';
import type { DecisionRule } from './domain.js';

export abstract class StoreApi {
  /** The live store. */
  abstract snapshot(): StoreView;
  /** The live store with `patches` applied, without saving anything (arm B of an experiment). */
  abstract preview(patches: Patch[]): StoreView;
  /** Make `patches` live as a new version. */
  abstract apply(patches: Patch[], reason: string): StoreVersion;
  abstract rollback(versionId: string): StoreView;
  abstract versions(): StoreVersion[];
  abstract rules(): Rules;
}

export abstract class AnalyticsApi {
  abstract summarize(events: ShopEvent[], arm: Arm): ArmMetrics;
  abstract compare(control: ShopEvent[], treatment: ShopEvent[], opts?: CompareOptions): Comparison;
  abstract decide(comparison: Comparison, rule: DecisionRule | undefined, opts?: DecideOptions): Decision;
  abstract overview(): Overview;
}

/** The shop events table (append-only). Producers: the simulator, live traffic. Readers: analytics, abtest. */
export abstract class ShopEventStore {
  abstract append(events: ShopEventInput[]): { accepted: ShopEvent[]; rejected: { index: number; error: string }[] };
  abstract list(filter?: ShopEventFilter): ShopEvent[];
}
