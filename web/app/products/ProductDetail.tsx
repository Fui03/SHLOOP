'use client';
import Link from 'next/link';
import { useCallback } from 'react';
import type { Product } from '@contracts/index.js';
import { api, type ProposalRow, type TopicCount } from '@/lib/api';
import { isBundle, optionValues, priceText, valueText } from '@/lib/catalog';
import { TOPIC_LABEL, VERDICT_LABEL, proposalProductId } from '@/lib/insights';
import { rm, shortDate, useApi } from '@/lib/useApi';
import p from '@/components/Page.module.css';
import { loadTests, TestCard, type TestRow } from '../experiments/TestCard';
import s from './product.module.css';

interface Data { products: Product[]; topics: TopicCount[]; proposals: ProposalRow[]; tests: TestRow[] }

/**
 * Everything about one product or bundle: the full description, options, what's inside, what buyers ask,
 * the AI's suggestion for it and its A/B tests. The list pages only link here.
 */
export function ProductDetail({ id }: { id: string }) {
  const load = useCallback(async (): Promise<Data> => {
    const products = await api.products();
    const [topics, proposals, tests] = await Promise.all([
      api.topics().catch(() => [] as TopicCount[]),
      api.proposals().catch(() => [] as ProposalRow[]),
      loadTests(products).catch(() => [] as TestRow[]),
    ]);
    return { products, topics, proposals, tests };
  }, []);
  const { data, error } = useApi(load);

  if (error) return <p className={p.error}>{error}</p>;
  if (!data) return <p className={p.muted}>Loading…</p>;

  const product = data.products.find((x) => x.id === id);
  if (!product) {
    return <section><Link href="/products" className={s.back}>← All products</Link><p className={p.muted}>No product {id}.</p></section>;
  }

  const nameOf = (pid: string) => data.products.find((x) => x.id === pid)?.name ?? pid;
  const asked = data.topics.filter((t) => t.productId === id && t.topic !== 'none').sort((a, b) => b.customers - a.customers);
  const inBundles = data.products.filter((b) => b.components?.slots.some((x) => x.product_id === id));
  const tests = data.tests.filter((t) => t.product?.id === id);
  const running = tests.find((t) => t.experiment.status === 'running');
  const past = tests.filter((t) => t.experiment.status !== 'running');
  const suggestion = data.proposals.find((r) => r.verdict.status !== 'fail' && proposalProductId(r.proposal.patches) === id);
  const bundle = isBundle(product);

  return (
    <section>
      <Link href="/products" className={s.back}>← All products</Link>

      <header className={`${p.card} ${s.hero}`}>
        <div className={s.tags}>
          <span className={p.chip}>{product.category}</span>
          {bundle && <span className={s.kindTag}>Bundle</span>}
          {running && <a href="#ab-test" className={s.abTag}>● Under A/B test</a>}
        </div>
        <div className={s.heroTop}>
          <h1 className={s.name}>{product.name}</h1>
          <span className={s.price}>{priceText(product)}</span>
        </div>
        <p className={s.description}>{product.page.description}</p>
        <span className={s.meta}>{product.id} · {product.status}</span>
      </header>

      {suggestion && (
        <Link href="/suggestions" className={s.suggestion}>
          <span className={s.suggestionHead}>
            <b>AI suggestion</b>
            <span className={s.suggestionStatus}>{VERDICT_LABEL[suggestion.verdict.status]}</span>
          </span>
          <span>{suggestion.proposal.hypothesis}</span>
          <span className={s.more}>Review in AI suggestions →</span>
        </Link>
      )}

      <div className={s.columns}>
        <section className={p.card}>
          <h2 className={s.h2}>Options buyers choose</h2>
          {product.page.option_groups.length === 0 ? <p className={p.muted}>One version only.</p> : (
            <dl className={s.options}>
              {product.page.option_groups.map((g) => (
                <div key={g.id}>
                  <dt>{g.label}{!g.required && <small> · optional</small>}</dt>
                  <dd>
                    {optionValues(g).map((v) => {
                      const isDefault = Array.isArray(g.default) ? g.default.includes(v.id) : g.default === v.id;
                      return <span key={v.id} className={isDefault ? s.valueDefault : s.value} title={isDefault ? 'Default choice' : undefined}>{valueText(v)}</span>;
                    })}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        <section className={p.card}>
          {bundle ? (
            <>
              <h2 className={s.h2}>What’s inside</h2>
              <ul className={s.inside}>
                {product.components!.slots.map((c) => (
                  <li key={c.slot}>
                    <Link href={`/products/${c.product_id}`}>{nameOf(c.product_id)}</Link>
                    <span>{[c.grade, c.style, c.colour].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
              </ul>
              {product.components!.item_total_if_bought_separately !== undefined && (
                <p className={s.save}>
                  Buyers save {rm(product.components!.item_total_if_bought_separately - product.base_price)}
                  <span> vs {rm(product.components!.item_total_if_bought_separately)} bought separately</span>
                </p>
              )}
            </>
          ) : (
            <>
              <h2 className={s.h2}>Also sold in bundles</h2>
              {inBundles.length === 0 ? <p className={p.muted}>Not part of any bundle.</p> : (
                <ul className={s.inside}>
                  {inBundles.map((b) => (
                    <li key={b.id}><Link href={`/products/${b.id}`}>{b.name}</Link><span>{rm(b.base_price)}</span></li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      </div>

      <section className={p.card}>
        <div className={s.sectionHead}>
          <h2 className={s.h2}>What buyers ask most</h2>
          <Link href={`/enquiries#${product.id}`} className={s.more}>See every question →</Link>
        </div>
        {asked.length === 0 ? <p className={p.muted}>No questions yet.</p> : (
          <ul className={s.asked}>
            {asked.slice(0, 3).map((t) => (
              <li key={t.topic}>
                <span className={s.askedCount}>{t.customers}</span>
                <div>
                  <b>{TOPIC_LABEL[t.topic]}</b>
                  {t.examples?.[0] && <q>{t.examples[0]}</q>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {running && (
        <div id="ab-test" className={s.testBlock}>
          <h2 className={s.blockTitle}>A/B test running</h2>
          <TestCard row={running} />
        </div>
      )}

      {past.length > 0 && (
        <section className={p.card}>
          <h2 className={s.h2}>Past A/B tests</h2>
          <ul className={s.inside}>
            {past.map((t) => (
              <li key={t.experiment.id}>
                <Link href={`/experiments/${t.experiment.id}`}>
                  {t.experiment.status === 'promoted' ? '✓ Version B won' : t.experiment.status === 'demoted' ? '✕ Version A kept' : '= No clear winner'}
                  {t.card && ` · ${t.card.a.buys} vs ${t.card.b.buys} bought`}
                </Link>
                <span>{t.experiment.finishedAt ? shortDate(t.experiment.finishedAt.slice(0, 10)) : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {product.page.faq.length > 0 && (
        <section className={p.card}>
          <h2 className={s.h2}>FAQ on the product page</h2>
          <dl className={s.faq}>
            {product.page.faq.map((f) => <div key={f.id}><dt>{f.q}</dt><dd>{f.a}</dd></div>)}
          </dl>
        </section>
      )}
    </section>
  );
}
