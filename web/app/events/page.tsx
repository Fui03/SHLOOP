'use client';
import { useEffect } from 'react';
import { api } from '@/lib/api';
import { rm, useApi } from '@/lib/useApi';
import s from '@/components/Page.module.css';

/** The shop events table (state/shop-events.jsonl): what simulated and live buyers did. Refreshes every 2 s. */
export default function EventsPage() {
  const summary = useApi(api.trackingSummary);
  const events = useApi(api.latestShopEvents);
  useEffect(() => {
    const t = setInterval(() => (summary.reload(), events.reload()), 2000);
    return () => clearInterval(t);
  }, [summary.reload, events.reload]);

  const sum = summary.data;
  return (
    <section>
      <h1 className={s.title}>Shop events</h1>
      {sum && (
        <div className={s.tiles}>
          <div className={s.tile}><b>{sum.events}</b><span>Events</span></div>
          <div className={s.tile}><b>{sum.buyers}</b><span>Buyers</span></div>
          {['view', 'click', 'add_to_cart', 'buy', 'ask', 'leave'].map((t) => (
            <div key={t} className={s.tile}><b>{sum.byType[t] ?? 0}</b><span>{t}</span></div>
          ))}
        </div>
      )}
      {sum && <p className={s.muted}>Stored in {sum.file}</p>}
      <div className={s.card}>
        <h2>Latest events</h2>
        {events.error && <p className={s.error}>{events.error}</p>}
        <table className={s.table}>
          <thead><tr><th>Time</th><th>Buyer</th><th>Type</th><th>Event</th><th>Product</th><th>Value</th><th>Reason</th></tr></thead>
          <tbody>
            {(events.data ?? []).slice().reverse().slice(0, 100).map((e) => (
              <tr key={e.id}>
                <td>{e.at.slice(11, 19)}</td>
                <td>{e.buyerId ?? e.sessionId}</td>
                <td>{e.buyerType ?? e.personaId}</td>
                <td>{e.type}</td>
                <td>{e.productId ?? '—'}</td>
                <td>{e.value ? rm(e.value) : ''}</td>
                <td>{e.text ?? e.reason ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
