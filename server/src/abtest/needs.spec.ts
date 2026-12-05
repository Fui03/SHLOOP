import catalog from '../../../data/packs/winter/catalog.json' with { type: 'json' };
import type { LlmService } from '../common/llm.service.js';
import type { Product, StoreView } from '../contracts/index.js';
import { Buyer, runBuyer } from './logic/buyers.js';
import { judgePrompt, keywordAnswers, keywordJudge, NEEDS, needQuestion, needsOf, parseJudgement, QUESTIONS, questionText, shopperText } from './logic/needs.js';
import { PageJudgeService } from './page-judge.service.js';

const products = catalog.products as unknown as Product[];
const w04 = products.find((p) => p.id === 'W04')!;
const withPage = (p: Product, page: Partial<Product['page']>): Product => ({ ...p, page: { ...p.page, ...page } });
const sizing = 'Sizes S to XL by waist; between sizes, take the bigger size.';

describe('shopper needs', () => {
  it('a need always has a true answer in the catalog attributes', () => {
    expect(needsOf(w04)).toEqual(['size', 'care']); // size_rule, inseam_cm, fit · care
    expect(needsOf(products.find((p) => p.id === 'W12')!)).toEqual([]); // hand warmers: nothing to doubt
  });

  it('the material question asks only what the catalog can answer', () => {
    const w01 = products.find((p) => p.id === 'W01')!; // catalog: which grades contain wool, no fabric
    const w07 = products.find((p) => p.id === 'W07')!; // catalog: material
    expect(needQuestion(w01, 'material')).toBe('Does it contain wool?');
    expect(needQuestion(w07, 'material')).toBe('What is it made of?');
    expect(needQuestion(w01, 'size')).toBe('Which size should I take, and how does it fit?');
    expect(judgePrompt('page', 'material', needQuestion(w01, 'material')).user).toContain("Shopper's question: Does it contain wool?");
  });

  it('a shopper reads only the name and description', () => {
    expect(shopperText(w04)).toBe(`Name: Fleece-lined Leggings\nDescription: ${w04.page.description}`);
  });

  it('keyword rules: the W04 description answers neither size nor care; a sizing line does', () => {
    expect(keywordJudge(w04, 'size')).toBe(false);
    expect(keywordJudge(w04, 'care')).toBe(false);
    expect(keywordJudge(withPage(w04, { description: `${w04.page.description} ${sizing}` }), 'size')).toBe(true);
    expect(keywordAnswers('Squashes into a pouch the size of a water bottle.', 'size')).toBe(false);
    expect(keywordAnswers('Machine wash cold.', 'care')).toBe(true);
  });

  it('keyword rules: everyday words that only look like an answer do not count', () => {
    expect(keywordAnswers('Available in store.', 'care')).toBe(false);
    expect(keywordAnswers('Store flat in a dry place.', 'care')).toBe(true);
    expect(keywordAnswers('The set contains two pairs.', 'ingredients')).toBe(false);
    expect(keywordAnswers('Easy to dress up or down. Soft fabric, premium material.', 'material')).toBe(false);
    expect(keywordAnswers('Lightweight down jacket.', 'material')).toBe(true);
    expect(keywordAnswers('Our top-rated leggings.', 'warmth')).toBe(false);
    expect(keywordAnswers('Rated to -5°C.', 'warmth')).toBe(true);
  });

  it('an FAQ or info block no longer counts: shoppers do not read them', () => {
    const faq = withPage(w04, { faq: [{ id: 'f', q: 'TODO question', a: 'TODO answer', sourceRefs: [] }] });
    expect(keywordJudge(faq, 'size')).toBe(false);
  });

  it('shoppers ask in their own words: the phrasing die picks one of four, with the product name filled in', () => {
    expect(questionText('size', 'Fleece-lined Leggings', 0)).toBe(
      "The description doesn't mention sizing. Which size should I get for Fleece-lined Leggings?",
    );
    expect(questionText('size', 'Fleece-lined Leggings', 0.99)).toBe("Hi, what size should I take in Fleece-lined Leggings? I'm usually an M.");
    const all = NEEDS.flatMap((n) => [0, 0.25, 0.5, 0.75].map((d) => questionText(n, 'X', d)));
    expect(new Set(all).size).toBe(24);
    expect(all.join(' ')).not.toContain('{name}');
  });

  it('three of four phrasings mention the page; none uses words the agent routes to another topic', () => {
    for (const n of NEEDS) {
      expect(QUESTIONS[n].filter((q) => /\b(description|says|stated|means)\b/i.test(q))).toHaveLength(3);
      for (const q of QUESTIONS[n]) expect(q).not.toMatch(/\b(change|swap|instead of|bundle|together|combo|return|refund|shipping|delivery|pickup|looking for|do you (sell|have))\b/i);
    }
  });

  it("the model's yes counts only with a quote that is really on the page", () => {
    const text = shopperText(withPage(w04, { description: sizing }));
    expect(parseJudgement('{"answered": true, "quote": "between sizes, take the bigger size"}', text)).toEqual({
      answered: true, quote: 'between sizes, take the bigger size',
    });
    expect(parseJudgement('{"answered": true, "quote": "true to size"}', text).answered).toBe(false); // invented
    expect(parseJudgement('{"answered": true, "quote": ""}', text).answered).toBe(false);
    expect(parseJudgement('not json', text).answered).toBe(false);
  });
});

describe('a shopper with a need', () => {
  const view = (p: Product): StoreView => ({
    versionId: 'v0', store: { id: 'winter', name: 'Kabus', currency: 'MYR' }, products: [p], policies: [], storePage: { faq: [], info_blocks: [] },
  });
  const asker: Buyer = {
    id: 'buyer_0001', type: 'unsure_buyer', landing: 'W04', wants: [{ productId: 'W04', price: 49 }], need: 'size',
    curiosity: 1, budget: 100, valueMarkup: 0.3, bundleBonus: 0, askPropensity: 1, doubtTolerance: 0, checkoutRate: 1,
  };
  const run = (p: Product, judge?: Parameters<typeof runBuyer>[2]['judge']) =>
    runBuyer(asker, view(p), { seed: 1, experimentId: 'e', arm: 'A', judge });

  it('asks about their need when the description does not answer it', () => {
    const ask = run(w04).find((e) => e.type === 'ask');
    expect(ask).toMatchObject({ reason: 'unclear:size' });
    expect(QUESTIONS.size.map((q) => q.replaceAll('{name}', w04.name))).toContain(ask?.text);
  });

  it('does not ask once the description answers it, but a TODO FAQ changes nothing', () => {
    expect(run(withPage(w04, { description: `${w04.page.description} ${sizing}` })).map((e) => e.type)).not.toContain('ask');
    expect(run(withPage(w04, { faq: [{ id: 'f', q: 'TODO', a: 'TODO', sourceRefs: [] }] })).map((e) => e.type)).toContain('ask');
  });

  it('nobody replies, so asking does not help: after asking they decide without the answer, like non-askers', () => {
    // doubtTolerance 0: can't do without knowing the size → asks, then leaves (no "wait for a reply" step)
    expect(run(w04).map((e) => [e.type, e.reason])).toEqual([['view', undefined], ['click', undefined], ['ask', 'unclear:size'], ['leave', 'unclear:size']]);
    // doubtTolerance 1: asks, then buys anyway without the answer
    const tolerant = runBuyer({ ...asker, doubtTolerance: 1 }, view(w04), { seed: 1, experimentId: 'e', arm: 'A' }).map((e) => e.type);
    expect(tolerant).toEqual(['view', 'click', 'ask', 'add_to_cart', 'buy']);
    // the same shopper who doesn't ask makes the same decision: asking changes nothing about whether they buy
    for (const doubtTolerance of [0, 1]) {
      const asks = runBuyer({ ...asker, doubtTolerance }, view(w04), { seed: 1, experimentId: 'e', arm: 'A' });
      const silent = runBuyer({ ...asker, doubtTolerance, askPropensity: 0 }, view(w04), { seed: 1, experimentId: 'e', arm: 'A' });
      expect(asks.at(-1)?.type).toBe(silent.at(-1)?.type);
    }
  });

  it('uses the judge it is given (the model, in the simulate script)', () => {
    expect(run(w04, () => true).map((e) => e.type)).not.toContain('ask');
  });
});

describe('PageJudgeService', () => {
  const llm = (reply: string, enabled = true) => {
    const chat = vi.fn(async () => reply);
    return { stub: { enabled, chat } as unknown as LlmService, chat };
  };
  const page = withPage(w04, { description: sizing });

  it('asks the model once per page and need, then remembers', async () => {
    const { stub, chat } = llm('{"answered": true, "quote": "Sizes S to XL by waist"}');
    const judge = new PageJudgeService(stub);
    expect(await judge.answer(page, 'size')).toEqual({ answered: true, quote: 'Sizes S to XL by waist', by: 'llm' });
    await judge.answer(page, 'size');
    expect(chat).toHaveBeenCalledTimes(1);
    const [[messages]] = chat.mock.calls as unknown as [[{ content: string }[]]];
    expect(messages[1].content).toContain('Description: Sizes S to XL'); // the page text only, no hidden attributes
    expect(messages[1].content).not.toContain('inseam');
  });

  it('falls back to the keyword rules without a key or when the call fails', async () => {
    const off = new PageJudgeService(llm('', false).stub);
    expect(await off.answer(w04, 'size')).toEqual({ answered: false, quote: null, by: 'keywords' });
    const failing = { enabled: true, chat: vi.fn(async () => { throw new Error('down'); }) } as unknown as LlmService;
    expect(await new PageJudgeService(failing).answer(page, 'size')).toMatchObject({ answered: true, by: 'keywords' });
  });
});
