'use client';
import Link from 'next/link';
import { useCallback, useEffect } from 'react';
import { changeSummary } from '@/lib/experiments';
import { int, useApi } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import { loadTests, Status, type TestRow } from './TestCard';
import s from './experiments.module.css';

/** All A/B tests, one line each. Open a test to compare its two versions in full. */
export default function ExperimentsPage() {
  const load = useCallback(() => loadTests(), []);
  const { data, error, reload } = useApi(load);
  useEffect(() => {
    const t = setInterval(reload, 2000); // live tests: shoppers arrive and the decision lands while you watch
    return () => clearInterval(t);
  }, [reload]);

  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;

  const open = (r: TestRow) => ['queued', 'running', 'evaluating'].includes(r.experiment.status);
  const running = data.filter(open);
  const past = data.filter((r) => !open(r))
    .sort((x, y) => (y.experiment.finishedAt ?? '').localeCompare(x.experiment.finishedAt ?? ''));

  return (
    <section>
      <h1 className={p.title}>A/B tests</h1>
      <p className={p.subtitle}>Two versions of a bundle, each shown to half of shoppers. Open a test to compare them.</p>

      {data.length === 0 && <div className={p.card}><p className={p.muted}>No A/B tests yet.</p></div>}
      <TestList title="Running now" rows={running} />
      <TestList title="Past tests" rows={past} />
    </section>
  );
}

function TestList({ title, rows }: { title: string; rows: TestRow[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h2 className={s.section}>{title}</h2>
      <ul className={s.rows}>
        {rows.map((r) => (
          <li key={r.experiment.id}>
            <Link href={`/experiments/${r.experiment.id}`} className={s.row}>
              <span className={s.rowMain}>
                <b>{r.product?.name ?? 'Store'}</b>
                <span>{changeSummary(r)}</span>
              </span>
              <span className={s.rowBought}>
                <span>{r.card ? <>{int(r.card.a.buys)} <i>vs</i> {int(r.card.b.buys)}</> : '—'}</span>
                <small>bought A vs B</small>
              </span>
              <span className={s.rowStatus}><Status experiment={r.experiment} /></span>
              <span className={s.chevron} aria-hidden>›</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
