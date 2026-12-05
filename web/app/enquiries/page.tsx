'use client';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import type { Product, Topic } from '@contracts/index.js';
import { api, type ProposalRow } from '@/lib/api';
import { TOPIC_HINT, TOPIC_LABEL, proposalProductId } from '@/lib/insights';
import { buyers, byProduct, byTopic, questionsFromLog, questionsHref, TOPIC_ORDER, type Question } from '@/lib/questions';
import { rm, shortDate, useApi } from '@/lib/useApi';
import { useHash } from '@/lib/useHash';
import p from '@/components/Page.module.css';
import s from './enquiries.module.css';

interface Data { questions: Question[]; products: Product[]; proposals: ProposalRow[] }
type Kind = 'all' | 'bundle' | 'single' | 'store';

/** '' is the whole store (questions not about one product). */
const STORE = '';
const isBundle = (x: Product) => Boolean(x.components);
const when = (iso: string) => `${shortDate(iso.slice(0, 10))}, ${iso.slice(11, 16)}`;

/**
 * Every question buyers asked, per product and per bundle. Pick a product to read all of its questions,
 * grouped by topic. The selected product lives in the URL hash (/enquiries#B01), so it can be linked to.
 */
export default function EnquiriesPage() {
  const load = useCallback(async (): Promise<Data> => {
    const [log, products, proposals] = await Promise.all([
      api.events(), api.products(), api.proposals().catch(() => [] as ProposalRow[]),
    ]);
    return { questions: questionsFromLog(log), products, proposals };
  }, []);
  const { data, error } = useApi(load);
  const [hash, navigateHash] = useHash();
  const [selected, filter, ...specificIds] = (hash ?? '').split('/').map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const topic = TOPIC_ORDER.find((value) => value === filter) ?? 'all';

  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;

  const open = (id: string | null) => navigateHash(id === null ? '' : questionsHref(id).split('#')[1]);
  const groups = byProduct(data.questions);
  const id = selected === 'store' ? STORE : selected;

  if (selected && (id === STORE || data.products.some((x) => x.id === id))) {
    return <ProductQuestions key={id} id={id} data={data} questions={groups.get(id) ?? []} groups={groups} open={open} topic={topic} specificIds={specificIds} navigateHash={navigateHash} />;
  }
  return <AllProducts data={data} groups={groups} open={open} />;
}

// ───────────────────────────── list of products ─────────────────────────────

function AllProducts({ data, groups, open }: { data: Data; groups: Map<string, Question[]>; open: (id: string) => void }) {
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');

  const rows = [
    ...data.products.map((x) => ({ id: x.id, product: x as Product | null, questions: groups.get(x.id) ?? [] })),
    { id: STORE, product: null, questions: groups.get(STORE) ?? [] },
  ]
    .filter((r) => kind === 'all'
      || (kind === 'store' && !r.product)
      || (kind === 'bundle' && r.product && isBundle(r.product))
      || (kind === 'single' && r.product && !isBundle(r.product)))
    .filter((r) => `${r.id} ${r.product?.name ?? 'whole store policies'}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.questions.length - a.questions.length || a.id.localeCompare(b.id));

  const productsAsked = [...groups.keys()].filter((k) => k !== STORE).length;
  const tabs: [Kind, string][] = [['all', 'All'], ['bundle', 'Bundles'], ['single', 'Single items'], ['store', 'Whole store']];

  return (
    <section>
      <h1 className={p.title}>Buyer questions</h1>
      <p className={p.subtitle}>
        {data.questions.length} questions from {buyers(data.questions)} buyers · {productsAsked} of {data.products.length} products asked about.
        Open a product or bundle to read every question, sorted by topic.
      </p>

      <div className={s.filters}>
        <input className={s.search} placeholder="Search by name or ID" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search products" />
        <div className={s.tabs}>
          {tabs.map(([k, label]) => (
            <button key={k} aria-pressed={k === kind} className={k === kind ? s.tabOn : s.tab} onClick={() => setKind(k)}>{label}</button>
          ))}
        </div>
      </div>

      <div className={s.grid}>
        {rows.map((r) => {
          const topics = byTopic(r.questions).sort((a, b) => b.questions.length - a.questions.length);
          return (
            <button key={r.id || 'store'} className={s.tile} onClick={() => open(r.id)} disabled={!r.questions.length}>
              <div className={s.tileHead}>
                <span className={r.product ? (isBundle(r.product) ? s.kindBundle : s.kindSingle) : s.kindStore}>
                  {r.product ? (isBundle(r.product) ? 'Bundle' : 'Single item') : 'Whole store'}
                </span>
                {r.product && <span className={p.muted}>{r.product.id}</span>}
              </div>
              <b className={s.tileName}>{r.product?.name ?? 'Store-wide questions'}</b>
              {r.questions.length ? (
                <>
                  <span className={s.tileCount}><b>{r.questions.length}</b> questions · {buyers(r.questions)} buyers</span>
                  <ul className={s.tileTopics}>
                    {topics.slice(0, 3).map((t) => (
                      <li key={t.topic}><span>{TOPIC_LABEL[t.topic]}</span><b>{t.questions.length}</b></li>
                    ))}
                    {topics.length > 3 && <li className={p.muted}>+ {topics.length - 3} more topics</li>}
                  </ul>
                  <span className={s.tileLink}>View all questions →</span>
                </>
              ) : <span className={s.tileEmpty}>No questions yet</span>}
            </button>
          );
        })}
        {!rows.length && <p className={p.muted}>Nothing matches.</p>}
      </div>
    </section>
  );
}

// ───────────────────────────── one product ─────────────────────────────

function ProductQuestions({ id, data, questions, groups, open, topic, specificIds, navigateHash }: {
  id: string; data: Data; questions: Question[]; groups: Map<string, Question[]>; open: (id: string | null) => void;
  topic: Topic | 'all'; specificIds: string[]; navigateHash: (fragment: string) => void;
}) {
  const setTopic = (value: Topic | 'all') => {
    navigateHash(questionsHref(id, value === 'all' ? undefined : value).split('#')[1]);
  };
  const product = data.products.find((x) => x.id === id) ?? null;
  const nameOf = (pid: string) => data.products.find((x) => x.id === pid)?.name ?? pid;
  const topics = byTopic(questions);
  const selectedIds = new Set(specificIds);
  const filtered = specificIds.length ? questions.filter((q) => selectedIds.has(q.id)) : questions;
  const shown = topic === 'all' ? topics : byTopic(filtered).filter((t) => t.topic === topic);
  const suggestion = data.proposals.find((r) => r.verdict.status !== 'fail' && (proposalProductId(r.proposal.patches) ?? STORE) === id);

  // Bundles link to the items inside; single items link to the bundles that contain them.
  const related = product
    ? isBundle(product)
      ? [...new Set(product.components!.slots.map((x) => x.product_id))]
      : data.products.filter((b) => b.components?.slots.some((x) => x.product_id === product.id)).map((b) => b.id)
    : [];

  return (
    <section>
      {topic === 'all' ? (
        <button className={s.back} onClick={() => open(null)}>← All products</button>
      ) : (
        <nav aria-label="Question location" className={s.crumbs}>
          <Link href="/more">More</Link>
          <span aria-hidden="true">›</span>
          {product ? (
            <>
              <Link href="/products">Products</Link>
              <span aria-hidden="true">›</span>
              <Link href={`/products/${product.id}`}>{product.name}</Link>
            </>
          ) : <span>Whole store</span>}
          <span aria-hidden="true">›</span>
          <a href={questionsHref(id)}>All questions</a>
          <span aria-hidden="true">›</span>
          <span aria-current="page">{TOPIC_LABEL[topic]}</span>
        </nav>
      )}

      <header className={`${p.card} ${s.header}`}>
        <div>
          <span className={product ? (isBundle(product) ? s.kindBundle : s.kindSingle) : s.kindStore}>
            {product ? (isBundle(product) ? 'Bundle' : 'Single item') : 'Whole store'}
          </span>
          <h1 className={s.headerTitle}>{product?.name ?? 'Store-wide questions'}</h1>
          <span className={p.muted}>
            {product ? `${product.id} · ${product.category} · ${rm(product.base_price)}` : 'Policies, delivery, and items you don’t sell'}
          </span>
          {product && <Link href={`/products/${product.id}`} className={s.productLink}>Open product page →</Link>}
        </div>
        <div className={s.stats}>
          <div><b>{questions.length}</b><span>questions</span></div>
          <div><b>{buyers(questions)}</b><span>buyers</span></div>
          <div><b>{topics.length}</b><span>topics</span></div>
        </div>
        {related.length > 0 && (
          <div className={s.related}>
            <span className={p.muted}>{product && isBundle(product) ? 'Items inside:' : 'In bundles:'}</span>
            {related.map((rid) => (
              <button key={rid} className={s.relatedLink} onClick={() => open(rid)}>
                {rid} · {nameOf(rid)} <span className={p.muted}>({groups.get(rid)?.length ?? 0})</span>
              </button>
            ))}
          </div>
        )}
      </header>

      {suggestion && (
        <Link href="/suggestions" className={s.suggestion}>
          <b>The AI agent has a suggestion for this {product ? (isBundle(product) ? 'bundle' : 'product') : 'store'}.</b>
          <span>{suggestion.proposal.hypothesis}</span>
          <span className={s.suggestionLink}>Review in AI suggestions →</span>
        </Link>
      )}

      {questions.length === 0 ? <div className={p.card}><p className={p.muted}>No questions about this yet.</p></div> : (
        <>
          <div className={s.topicTabs} role="tablist" aria-label="Filter by topic">
            <button role="tab" aria-selected={topic === 'all'} className={topic === 'all' ? s.tabOn : s.tab} onClick={() => setTopic('all')}>
              All topics ({questions.length})
            </button>
            {topics.map((t) => (
              <button key={t.topic} role="tab" aria-selected={topic === t.topic} className={topic === t.topic ? s.tabOn : s.tab} onClick={() => setTopic(t.topic)}>
                {TOPIC_LABEL[t.topic]} ({t.questions.length})
              </button>
            ))}
          </div>

          {!shown.length && <div className={p.card}><p className={p.muted}>No matching questions.</p></div>}
          {shown.map((g) => (
            <div key={g.topic} className={`${p.card} ${s.category}`}>
              <div className={s.categoryHead}>
                <div>
                  <h2>{TOPIC_LABEL[g.topic]}</h2>
                  <span className={p.muted}>{TOPIC_HINT[g.topic]}</span>
                </div>
                <span className={s.categoryCount}>{g.questions.length} questions · {buyers(g.questions)} buyers</span>
              </div>
              <ol className={s.questions}>
                {g.questions.map((q) => (
                  <li key={q.id}>
                    <q>{q.text}</q>
                    <span className={s.meta}>{q.customerId} · {when(q.at)}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
