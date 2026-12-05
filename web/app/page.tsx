'use client';
import Link from 'next/link';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { proposalProductId } from '@/lib/insights';
import { loadBusinessOverview, PERIOD_DAYS, type BusinessOverview } from '@/lib/overview';
import { int, pct, rm, shortDate, useApi } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import s from './overview.module.css';

/**
 * Business overview: the essentials only. Revenue, orders, conversion rate and CTR, revenue by day,
 * and short lists that link into each product for the details.
 */
export default function OverviewPage() {
  const { data, error } = useApi(loadBusinessOverview);
  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;

  const { current, delta } = data;
  return (
    <section>
      <h1 className={p.title}>Business overview</h1>
      <p className={p.subtitle}>
        {data.source === 'events' ? `Last ${PERIOD_DAYS} days, compared with the ${PERIOD_DAYS} before` : `${shortDate(data.from)} – ${shortDate(data.to)}`}
      </p>

      <div className={s.kpis}>
        <Kpi label="Revenue" value={rm(current.revenue)} delta={delta.revenue} how="Sum of the catalog price of every item bought" />
        <Kpi label="Orders" value={int(current.buys)} delta={delta.buys} how="Number of buys" />
        <Kpi label="Conversion rate" value={pct(current.conversionRate)} delta={delta.conversionRate} how="Buys ÷ product views" />
        <Kpi label="Click-through rate" value={pct(current.ctr)} delta={delta.ctr} how="Clicks ÷ product views" />
      </div>

      <div className={p.card}>
        <h2>Revenue by day</h2>
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={data.revenueByDay} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.18} />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="date" tickFormatter={shortDate} fontSize={12} tickLine={false} axisLine={false} minTickGap={24} stroke="var(--muted)" />
            <YAxis fontSize={12} tickLine={false} axisLine={false} width={56} stroke="var(--muted)" tickFormatter={(v: number) => `RM${int(v)}`} />
            <Tooltip
              labelFormatter={(d) => shortDate(String(d))}
              formatter={(v, _n, item) => [`${rm(Number(v))} · ${item.payload.orders} orders`, 'Revenue']}
              contentStyle={{ borderRadius: 8, border: '1px solid var(--line)', fontSize: 13 }}
            />
            <Area type="monotone" dataKey="revenue" stroke="var(--accent)" strokeWidth={2} fill="url(#rev)" isAnimationActive={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--panel)' }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className={s.grid}>
        <Suggestions data={data} />
        <div className={p.card}>
          <h2>Asked for, not sold</h2>
          {data.demandGaps.length === 0 ? <p className={p.muted}>Nothing yet.</p> : (
            <ul className={s.list}>
              {data.demandGaps.map((g) => (
                <li key={g.label}><span>{g.label}</span><b>{g.count} buyers</b></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

/** One line per suggestion: which product, how many buyers asked, and whether it waits for you. */
function Suggestions({ data }: { data: BusinessOverview }) {
  const rows = data.suggestions.map(({ proposal, verdict }) => {
    const id = proposalProductId(proposal.patches);
    const buyers = data.topics.filter((t) => t.productId === id && t.topic !== 'none').reduce((m, t) => Math.max(m, t.customers), 0);
    return { key: proposal.id, id, name: id ? data.products.find((x) => x.id === id)?.name ?? id : 'Whole store', buyers, waiting: verdict.status === 'needs_approval' };
  });
  return (
    <div className={p.card}>
      <div className={s.cardHead}>
        <h2>AI suggestions</h2>
        <Link href="/suggestions" className={s.link}>See all →</Link>
      </div>
      {rows.length === 0 ? <p className={p.muted}>No suggestions yet.</p> : (
        <ul className={s.list}>
          {rows.map((r) => (
            <li key={r.key}>
              <Link href={r.id ? `/products/${r.id}` : '/suggestions'} className={s.rowLink}>{r.name}</Link>
              <span className={s.right}>
                {r.buyers > 0 && <span className={p.muted}>{r.buyers} buyers asked</span>}
                <span className={r.waiting ? s.badgeWarn : s.badgeInfo}>{r.waiting ? 'Needs approval' : 'Testing'}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Kpi({ label, value, delta, how }: { label: string; value: string; delta: number | null; how: string }) {
  return (
    <div className={s.kpi} title={how}>
      <span className={s.kpiLabel}>{label}</span>
      <b className={s.kpiValue}>{value}</b>
      {delta !== null && (
        <span className={delta >= 0 ? s.up : s.down}>{delta >= 0 ? '▲' : '▼'} {pct(Math.abs(delta))}</span>
      )}
    </div>
  );
}
