'use client';
import Link from 'next/link';
import { use, useCallback } from 'react';
import { useApi } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import { loadTests, TestCard } from '../TestCard';
import s from '../experiments.module.css';

/** One A/B test in full: both versions side by side, buyers and revenue for each. */
export default function ExperimentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const load = useCallback(() => loadTests(), []);
  const { data, error } = useApi(load);

  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;
  const row = data.find((r) => r.experiment.id === decodeURIComponent(id));

  return (
    <section>
      <Link href="/experiments" className={s.back}>← All A/B tests</Link>
      {row ? <TestCard row={row} /> : <p className={p.muted}>No test called {id}.</p>}
    </section>
  );
}
