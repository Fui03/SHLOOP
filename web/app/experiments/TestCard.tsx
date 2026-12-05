'use client';
import Link from 'next/link';
import type { ArmMetrics, Experiment, Product } from '@contracts/index.js';
import { api } from '@/lib/api';
import { scorecard, versionsOf, type Scorecard, type VersionLine } from '@/lib/experiments';
import { int, pct, rm, shortDate } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import s from './experiments.module.css';

/** One A/B test, ready to show: the two versions, their numbers, and the product it is about. */
export interface TestRow { experiment: Experiment; card: Scorecard | null; a: VersionLine[]; b: VersionLine[]; product: Product | null }

export const RESULT: Record<Experiment['status'], string> = {
  queued: 'Queued · another test is running on this product',
  running: 'Running',
  evaluating: 'Deciding…',
  promoted: 'Version B won · now live',
  demoted: 'Version A kept · B sold less',
  held: 'No clear winner · A kept',
};

/** Load tests with their numbers. Running tests have no server result yet, so their numbers come from their events. */
export async function loadTests(products?: Product[]): Promise<TestRow[]> {
  const [experiments, catalog] = await Promise.all([api.experiments(), products ? Promise.resolve(products) : api.products()]);
  return Promise.all(experiments.map(async (experiment) => {
    const events = experiment.result ? null : await api.experimentEvents(experiment.id).catch(() => null);
    const v = versionsOf(experiment, catalog);
    return {
      experiment, a: v.a, b: v.b,
      product: catalog.find((x) => x.id === v.productId) ?? null,
      card: scorecard(experiment, events, catalog),
    };
  }));
}

export function Status({ experiment }: { experiment: Experiment }) {
  return <span className={s[`status_${experiment.status}`]}>{RESULT[experiment.status]}</span>;
}

export function TestCard({ row }: { row: TestRow }) {
  const { experiment, card, product } = row;
  const isRunning = experiment.status === 'running';
  const winner = experiment.status === 'promoted' ? 'B' : experiment.status === 'demoted' ? 'A' : null;
  const leader = isRunning ? card?.leader ?? null : winner;
  // live tests report finished buyers per arm and their threshold; fall back to the shoppers seen in the events
  const target = experiment.threshold ?? experiment.sessionsPerArm;
  const done = experiment.buyersPerArm ? Math.min(experiment.buyersPerArm.A, experiment.buyersPerArm.B) : card ? Math.min(card.a.sessions, card.b.sessions) : 0;
  const progress = target ? Math.min(1, done / target) : 0;

  return (
    <article id={experiment.id} className={`${p.card} ${s.test}`}>
      <header className={s.head}>
        <div>
          <span className={s.kind}>Bundle test</span>
          <h3 className={s.title}>
            {product ? <Link href={`/products/${product.id}`} className={s.titleLink}>{product.name}</Link> : 'Store'}
            {product && <span className={s.id}>{product.id} · {rm(product.base_price)}</span>}
          </h3>
          <span className={p.muted}>
            {shortDate(experiment.startedAt.slice(0, 10))}
            {experiment.finishedAt ? ` – ${shortDate(experiment.finishedAt.slice(0, 10))}` : ' – now'}
          </span>
        </div>
        <div className={s.headRight}>
          <Status experiment={experiment} />
          {isRunning && (card || experiment.buyersPerArm) && (
            <div className={s.progress} title={`${Math.round(progress * 100)}% of the shoppers needed before deciding`}>
              <div className={s.progressBar}><div style={{ width: `${progress * 100}%` }} /></div>
              <span>{int(done)} of {int(target)} shoppers per version</span>
            </div>
          )}
        </div>
      </header>

      <p className={s.hypothesis}>{experiment.proposal.hypothesis}</p>

      <div className={s.versions}>
        <Version arm="A" label="Version A · live" lines={row.a} metrics={card?.a} lead={leader === 'A'} winner={winner === 'A'} />
        <span className={s.vs}>vs</span>
        <Version arm="B" label="Version B · change" lines={row.b} metrics={card?.b} lead={leader === 'B'} winner={winner === 'B'} />
      </div>

      {card ? (
        <>
          <div className={s.compare}>
            <Pair label="People who bought" a={card.a.buys} b={card.b.buys} format={int} />
            <Pair label="Revenue" a={card.a.revenue} b={card.b.revenue} format={rm} />
          </div>
          <Verdict card={card} experiment={experiment} />
        </>
      ) : <p className={p.muted}>No shoppers yet.</p>}
    </article>
  );
}

function Version({ arm, label, lines, metrics, lead, winner }: {
  arm: 'A' | 'B'; label: string; lines: VersionLine[]; metrics?: ArmMetrics; lead: boolean; winner: boolean;
}) {
  return (
    <div className={`${s.version} ${arm === 'A' ? s.armA : s.armB} ${winner ? s.won : ''}`}>
      <div className={s.versionHead}>
        <span className={s.armDot} aria-hidden />
        <b>{label}</b>
        {winner ? <span className={s.badge}>Winner</span> : lead ? <span className={s.badgeSoft}>Ahead so far</span> : null}
      </div>
      <ul className={s.items}>
        {lines.map((l, i) => (
          <li key={i} className={l.changed ? s.changed : undefined}>
            {l.text}{l.changed && <span className={s.changedTag}>{arm === 'B' ? 'new' : 'swapped out'}</span>}
          </li>
        ))}
      </ul>
      {metrics && (
        <div className={s.numbers}>
          <div><b>{int(metrics.buys)}</b><span>bought</span></div>
          <div><b>{rm(metrics.revenue)}</b><span>revenue</span></div>
          <div><b>{pct(metrics.cvr)}</b><span>of {int(metrics.sessions)} shoppers</span></div>
        </div>
      )}
    </div>
  );
}

/** Two bars on one scale, A in the accent blue and B in orange, each with its value written beside it. */
function Pair({ label, a, b, format }: { label: string; a: number; b: number; format: (x: number) => string }) {
  const max = Math.max(a, b, 1);
  return (
    <div className={s.pair}>
      <span className={s.pairLabel}>{label}</span>
      {([['A', a], ['B', b]] as const).map(([arm, v]) => (
        <div key={arm} className={s.pairRow} title={`Version ${arm}: ${format(v)}`}>
          <span className={s.pairArm}>{arm}</span>
          <div className={s.pairTrack}><div className={arm === 'A' ? s.barA : s.barB} style={{ width: `${(v / max) * 100}%` }} /></div>
          <span className={s.pairValue}>{format(v)}</span>
        </div>
      ))}
    </div>
  );
}

function Verdict({ card, experiment }: { card: Scorecard; experiment: Experiment }) {
  const { lift, pBetter, interim } = card;
  const more = lift === null ? null : lift >= 0 ? `sold ${pct(lift)} more per shopper` : `sold ${pct(-lift)} less per shopper`;
  return (
    <p className={s.verdict}>
      {interim ? 'So far, version B ' : 'Version B '}{more ?? 'has no comparison yet'}.
      {pBetter !== null && <> Chance B is really better: <b>{pct(pBetter)}</b> (B goes live at 95%).</>}
      {experiment.result?.paired && (
        <span className={p.muted}>
          {' '}Matched shoppers: of {int(experiment.result.paired.pairs)} pairs with the same preferences, only the B shopper bought in{' '}
          {int(experiment.result.paired.bOnly)} and only the A shopper in {int(experiment.result.paired.aOnly)}.
        </span>
      )}
      {experiment.decision && <span className={p.muted}> {experiment.decision.reasons.join('; ')}</span>}
      {interim && <span className={p.muted}> The test is still collecting shoppers; numbers will move.</span>}
    </p>
  );
}
