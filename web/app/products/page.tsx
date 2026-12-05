'use client';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import type { Experiment, Product } from '@contracts/index.js';
import { api, type TopicCount } from '@/lib/api';
import { isBundle, priceText } from '@/lib/catalog';
import { runningTests } from '@/lib/experiments';
import { useApi } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import s from './products.module.css';

interface Data { products: Product[]; questions: Map<string, number>; testing: Map<string, string> }

/** The catalog at a glance: name, price and a tag or two. Open a product for everything else. */
export default function ProductsPage() {
  const load = useCallback(async (): Promise<Data> => {
    const [products, topics, experiments] = await Promise.all([
      api.products(),
      api.topics().catch(() => [] as TopicCount[]),
      api.experiments().catch(() => [] as Experiment[]),
    ]);
    const questions = new Map<string, number>();
    for (const t of topics) if (t.productId && t.topic !== 'none') questions.set(t.productId, (questions.get(t.productId) ?? 0) + t.customers);
    return { products, questions, testing: runningTests(experiments) };
  }, []);
  const { data, error } = useApi(load);
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');

  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;

  const categories = ['All', ...new Set(data.products.map((x) => x.category))];
  const shown = data.products.filter((x) =>
    (category === 'All' || x.category === category) &&
    `${x.id} ${x.name}`.toLowerCase().includes(query.trim().toLowerCase()));
  const groups = categories.slice(1)
    .map((c) => ({ category: c, items: shown.filter((x) => x.category === c) }))
    .filter((g) => g.items.length);

  return (
    <section>
      <h1 className={p.title}>Products</h1>
      <p className={p.subtitle}>{data.products.length} products · open one to see its details, questions and tests</p>

      <div className={s.filters}>
        <input className={s.search} placeholder="Search by name or ID" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search products" />
        <div className={s.tabs}>
          {categories.map((c) => (
            <button key={c} aria-pressed={c === category} className={c === category ? s.tabOn : s.tab} onClick={() => setCategory(c)}>{c}</button>
          ))}
        </div>
      </div>

      {groups.map((g) => (
        <div key={g.category} className={s.group}>
          <h2 className={s.groupTitle}>{g.category}</h2>
          <ul className={s.grid}>
            {g.items.map((x) => (
              <li key={x.id}>
                <Link href={`/products/${x.id}`} className={s.card}>
                  <span className={s.name}>{x.name}</span>
                  <span className={s.price}>{priceText(x)}</span>
                  <span className={s.tags}>
                    {isBundle(x) && <span className={s.bundleTag}>Bundle</span>}
                    {data.testing.has(x.id) && <span className={s.abTag}>A/B test</span>}
                    {data.questions.get(x.id) ? <span className={s.asked}>{data.questions.get(x.id)} questions</span> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!shown.length && <p className={p.muted}>No products match.</p>}
    </section>
  );
}
