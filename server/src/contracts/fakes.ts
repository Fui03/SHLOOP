/**
 * In-memory fakes for every cross-module token, built from ./fixtures.
 * Use them until the real service is ready, and in other modules' unit tests. Owner: Wei Jin.
 */
import type { Patch, Rules, StoreVersion, StoreView } from './domain.js';
import type { Arm, ArmMetrics, Comparison, Decision, ShopEvent } from './experiment.js';
import type { Overview } from './analytics.js';
import { AnalyticsApi, StoreApi } from './services.js';
import storeViewFixture from './fixtures/store-view.json' with { type: 'json' };
import comparisonFixture from './fixtures/comparison.json' with { type: 'json' };
import overviewFixture from './fixtures/overview.json' with { type: 'json' };

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export class FakeStoreApi extends StoreApi {
  private view = clone(storeViewFixture) as StoreView;
  private history: StoreVersion[] = [];

  snapshot(): StoreView {
    return clone(this.view);
  }
  preview(patches: Patch[]): StoreView {
    return { ...clone(this.view), versionId: `${this.view.versionId}+preview(${patches.length})` };
  }
  apply(patches: Patch[], reason: string): StoreVersion {
    const version: StoreVersion = {
      id: `v${this.history.length + 1}`,
      parentId: this.view.versionId,
      createdAt: new Date().toISOString(),
      patches,
      reason,
    };
    this.history.push(version);
    this.view = { ...this.view, versionId: version.id };
    return version;
  }
  rollback(versionId: string): StoreView {
    this.view = { ...this.view, versionId };
    return clone(this.view);
  }
  versions(): StoreVersion[] {
    return clone(this.history);
  }
  rules(): Rules {
    return { decision: { primary_metric: 'cvr', promote: { p_better_min: 0.95 }, reject: { p_worse_min: 0.8 } } };
  }
}

export class FakeAnalyticsApi extends AnalyticsApi {
  summarize(events: ShopEvent[], arm: Arm): ArmMetrics {
    const c = clone(comparisonFixture) as Comparison;
    return { ...(arm === 'A' ? c.a : c.b), sessions: new Set(events.map((e) => e.sessionId)).size };
  }
  compare(): Comparison {
    return clone(comparisonFixture) as Comparison;
  }
  decide(comparison: Comparison): Decision {
    return comparison.pBetter >= 0.95
      ? { outcome: 'promote', reasons: ['fake: pBetter >= 0.95'] }
      : { outcome: 'hold', reasons: ['fake: not enough evidence'] };
  }
  overview(): Overview {
    return clone(overviewFixture) as Overview;
  }
}
