'use client';

import Link from 'next/link';
import type { Overview, Product, Topic } from '@contracts/index.js';
import { api } from '@/lib/api';
import { TOPIC_LABEL } from '@/lib/insights';
import { byProduct, questionsFromLog, questionsHref, type Question } from '@/lib/questions';
import { useApi } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import s from './more.module.css';

const NAME_TOPICS = ['product_name_misleading', 'product_description_misleading'] as const;

async function load() {
  const [log, products, overview] = await Promise.all([api.events(), api.products(), api.overview().catch(() => null)]);
  return { questions: questionsFromLog(log), products, gaps: overview?.demandGaps ?? [] };
}

type QuestionLink = { label: string; href: string; questions: number };
type ProductRow = { id: string; name: string; links: QuestionLink[] };
type Category = { id: string; title: string; detail: string; rows: ProductRow[]; empty: string };

function countLabel(count: number) {
  return `${count} ${count === 1 ? 'question' : 'questions'}`;
}

function productRows(products: Product[], groups: Map<string, Question[]>, topics: readonly Topic[]): ProductRow[] {
  return products.flatMap(({ id, name }) => {
    const questions = groups.get(id) ?? [];
    const links = topics.flatMap((topic) => {
      const count = questions.filter((q) => q.topic === topic).length;
      return count ? [{ label: TOPIC_LABEL[topic], href: questionsHref(id, topic), questions: count }] : [];
    });
    return links.length ? [{ id, name, links }] : [];
  }).sort((a, b) => {
    const nameQuestion = (row: ProductRow) => row.links.some((link) => link.label === TOPIC_LABEL.product_name_misleading);
    const count = (row: ProductRow) => row.links.reduce((total, link) => total + link.questions, 0);
    return Number(nameQuestion(b)) - Number(nameQuestion(a)) || count(b) - count(a) || a.name.localeCompare(b.name);
  });
}

function words(value: string) {
  return value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function demandRows(gaps: Overview['demandGaps'], questions: Question[]): ProductRow[] {
  const demand = questions.filter((q) => q.topic === 'item_not_found');
  if (!gaps.length) {
    const requests = new Map<string, Question[]>();
    for (const question of demand) {
      const key = words(question.text).join(' ');
      const group = requests.get(key) ?? [];
      group.push(question);
      requests.set(key, group);
    }
    return [...requests.values()].flatMap((group) => groupDemand(group[0].id, group[0].text, group));
  }
  const used = new Set<string>();
  const rows = gaps.flatMap((gap, index) => {
    const terms = words(gap.label).map((word) => word.replace(/s$/, ''));
    const matched = demand.filter((q) => {
      if (used.has(q.id)) return false;
      const tokens = words(q.text).map((word) => word.replace(/s$/, ''));
      return gap.examples.includes(q.text) || (terms.length > 0 && terms.every((word) => tokens.includes(word)));
    });
    for (const question of matched) used.add(question.id);
    return groupDemand(`gap_${index}`, gap.label, matched);
  });
  const other = demand.filter((q) => !used.has(q.id));
  return [...rows, ...groupDemand('other', 'Other requested items', other)];
}

function groupDemand(id: string, name: string, questions: Question[]): ProductRow[] {
  const groups = byProduct(questions);
  const links = [...groups].map(([productId, group]) => ({
    label: productId ? 'Product questions' : 'Store-wide questions',
    href: questionsHref(productId || null, 'item_not_found', group.map((q) => q.id)),
    questions: group.length,
  }));
  return links.length ? [{ id, name, links }] : [];
}

function Rows({ rows, categories }: { rows: ProductRow[]; categories: boolean }) {
  return (
    <ul className={s.rows}>
      {rows.map((row) => (
        <li key={row.id} className={s.row}>
          {row.links.length === 1 ? (
            <Link className={s.rowLink} href={row.links[0].href}>
              <span className={s.rowLabel}>
                <strong>{row.name}</strong>
                {categories && <span>{row.links[0].label}</span>}
              </span>
              <span className={s.rowEnd}>{countLabel(row.links[0].questions)} <span aria-hidden="true">›</span></span>
            </Link>
          ) : (
            <div className={s.multi}>
              <strong>{row.name}</strong>
              <div className={s.topics}>
                {row.links.map((link) => (
                  <Link key={link.href} href={link.href}>{link.label} · {countLabel(link.questions)} <span aria-hidden="true">›</span></Link>
                ))}
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function MorePage() {
  const { data, error } = useApi(load);
  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;

  const { products, questions, gaps } = data;
  const groups = byProduct(questions);
  const alreadyBundled = new Set(products.flatMap((product) => product.components?.slots.map((slot) => slot.product_id) ?? []));
  const categories: Category[] = [
    { id: 'naming', title: 'Naming and description unclear', detail: 'Products buyers asked to understand better.', rows: productRows(products, groups, NAME_TOPICS), empty: 'No name or description questions yet.' },
    { id: 'bundling', title: 'Bundling options', detail: 'Requests to swap items or choose different colours in an existing bundle.', rows: productRows(products.filter((x) => x.components), groups, ['bundle_swap']), empty: 'No bundle swap requests yet.' },
    { id: 'single-to-bundle', title: 'Single items to bundle', detail: 'Bundle requests for products currently sold on their own.', rows: productRows(products.filter((x) => !x.components && !alreadyBundled.has(x.id)), groups, ['bundle_offer']), empty: 'No bundle requests for standalone items yet.' },
    { id: 'demand-gap', title: 'Demand gaps', detail: 'Items buyers asked for that you don’t sell.', rows: demandRows(gaps, questions), empty: 'No unmet demand questions yet.' },
  ];

  return (
    <section>
      <h1 className={p.title}>More</h1>
      <p className={p.subtitle}>Browse buyer questions by category and jump straight to the relevant questions.</p>
      <div className={s.grid}>
        {categories.map(({ id, title, detail, rows, empty }) => (
          <section key={id} aria-labelledby={id} className={s.panel}>
            <div className={s.header}>
              <h2 id={id}>{title}</h2>
              <p>{detail}</p>
            </div>
            {rows.length ? (
              <>
                <Rows rows={rows.slice(0, 4)} categories={id === 'naming'} />
                {rows.length > 4 && (
                  <details className={s.more}>
                    <summary>Show {rows.length - 4} more {rows.length === 5 ? 'product' : 'products'}</summary>
                    <Rows rows={rows.slice(4)} categories={id === 'naming'} />
                  </details>
                )}
              </>
            ) : <p className={s.empty}>{empty}</p>}
          </section>
        ))}
      </div>
    </section>
  );
}
