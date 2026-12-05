'use client';
import { useCallback, useState } from 'react';
import type { OptionGroup, Patch, Product, VerdictStatus } from '@contracts/index.js';
import { api, type ProposalRow, type TopicCount } from '@/lib/api';
import { TOPIC_LABEL, VERDICT_LABEL, describePatch, proposalProductId } from '@/lib/insights';
import { useApi } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import s from './suggestions.module.css';

interface Data { proposals: ProposalRow[]; topics: TopicCount[]; products: Product[] }

const ORDER: VerdictStatus[] = ['needs_approval', 'pass', 'fail'];
const INTRO: Record<VerdictStatus, string> = {
  needs_approval: 'Changes to bundles and policies wait for you. Approving one starts an A/B test; nothing goes live until it wins.',
  pass: 'Low-risk page changes that passed your rules. They are being A/B tested against the live store.',
  fail: 'Ideas the agent had that broke one of your rules (price, claims, policy). Shown so you can see what was stopped.',
};

/** What the AI agent suggests after a month of buyer questions. */
export default function SuggestionsPage() {
  const load = useCallback(async (): Promise<Data> => {
    const [proposals, topics, products] = await Promise.all([api.proposals(), api.topics(), api.products()]);
    return { proposals, topics, products };
  }, []);
  const { data, error } = useApi(load);
  const [approved, setApproved] = useState<Record<string, 'sending' | 'done' | string>>({});

  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;

  const approve = (id: string) => {
    setApproved((a) => ({ ...a, [id]: 'sending' }));
    api.approve(id).then(
      () => setApproved((a) => ({ ...a, [id]: 'done' })),
      (e: unknown) => setApproved((a) => ({ ...a, [id]: String(e) })),
    );
  };

  return (
    <section>
      <h1 className={p.title}>AI suggestions</h1>
      <p className={p.subtitle}>
        The agent reads every buyer question, counts how many different customers ask the same thing about a product,
        and suggests a change to your store once enough of them do.
      </p>

      {data.proposals.length === 0 && <div className={p.card}><p className={p.muted}>No suggestions yet.</p></div>}

      {ORDER.map((status) => {
        const rows = data.proposals.filter((r) => r.verdict.status === status);
        if (!rows.length) return null;
        return (
          <div key={status} className={s.group}>
            <h2 className={s.groupTitle}>{VERDICT_LABEL[status]} <span className={s.count}>{rows.length}</span></h2>
            <p className={s.groupIntro}>{INTRO[status]}</p>
            {rows.map((row) => (
              <SuggestionCard key={row.proposal.id} row={row} data={data} state={approved[row.proposal.id]} onApprove={approve} />
            ))}
          </div>
        );
      })}
    </section>
  );
}

function SuggestionCard({ row, data, state, onApprove }: { row: ProposalRow; data: Data; state?: string; onApprove: (id: string) => void }) {
  const { proposal, verdict } = row;
  const productId = proposalProductId(proposal.patches);
  const product = data.products.find((x) => x.id === productId);
  const asked = data.topics
    .filter((t) => t.productId === productId && t.topic !== 'none')
    .sort((a, b) => b.customers - a.customers)[0];

  return (
    <article className={`${p.card} ${s.card} ${s[verdict.status]}`}>
      <header className={s.head}>
        <div>
          <span className={s.product}>{product ? `${product.id} · ${product.name}` : 'Whole store'}</span>
          {asked && <span className={p.chip}>{TOPIC_LABEL[asked.topic]}</span>}
        </div>
        {asked && <span className={s.buyers}><b>{asked.customers}</b> buyers asked</span>}
      </header>

      <p className={s.hypothesis}>{proposal.hypothesis}</p>

      {asked?.examples?.length ? (
        <div className={s.quotes}>
          {asked.examples.slice(0, 3).map((q) => <q key={q}>{q}</q>)}
        </div>
      ) : null}

      <h3 className={s.h3}>What would change</h3>
      <ul className={s.changes}>
        {proposal.patches.map((patch) => (
          <li key={patch.id}>
            {describePatch(patch, data.products)}
            <ComboPreview patch={patch} product={product} />
          </li>
        ))}
      </ul>

      {verdict.violations.length > 0 && (
        <ul className={s.violations}>{verdict.violations.map((v) => <li key={v}>⚠ {v}</li>)}</ul>
      )}

      {verdict.status === 'needs_approval' && (
        <footer className={s.actions}>
          {state === 'done' ? (
            <span className={s.done}>✓ Approved. A/B test started; see A/B tests for results.</span>
          ) : (
            <button className={p.button} disabled={state === 'sending'} onClick={() => onApprove(proposal.id)}>
              {state === 'sending' ? 'Sending…' : 'Approve and A/B test'}
            </button>
          )}
          {state && state !== 'done' && state !== 'sending' && <span className={p.error}>{state}</span>}
        </footer>
      )}
    </article>
  );
}

/** For a per-item colour choice on a bundle: show every combination it unlocks, and which one is sold today. */
function ComboPreview({ patch, product }: { patch: Patch; product?: Product }) {
  if (patch.type !== 'add_option_group') return null;
  const g = patch.payload as OptionGroup;
  if (g.type !== 'slots' || !g.count || !g.values?.length) return null;

  const label = (id: string) => g.values?.find((v) => v.id === id)?.label ?? id;
  const today = (product?.components?.slots ?? []).map((x) => x.colour).filter(Boolean).sort().join('+');
  const combos: string[][] = [];
  const ids = g.values.map((v) => v.id);
  const walk = (start: number, picked: string[]) => {
    if (picked.length === g.count) return void combos.push(picked);
    for (let i = start; i < ids.length; i++) walk(i, [...picked, ids[i]]);
  };
  walk(0, []);

  return (
    <div className={s.combos}>
      {combos.map((c) => {
        const isToday = [...c].sort().join('+') === today;
        return (
          <span key={c.join('+')} className={isToday ? s.comboToday : s.comboNew}>
            {c.map(label).join(' + ')}{isToday ? ' · sold today' : ' · new'}
          </span>
        );
      })}
    </div>
  );
}
