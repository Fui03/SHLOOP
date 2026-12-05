/**
 * What a simulated shopper wants to know before buying, and whether the page tells them. Owner: Jing Min.
 *
 * A shopper sees only what the team doc's product schema shows: the product's **name and description**.
 * FAQs, info blocks and the catalog's hidden attributes are not read. Each shopper has one need (size, material…),
 * taken from the attributes the product really has, so a need always has a true answer the seller could write down.
 * Whether the page answers it is decided once per (page text, need): by the model when a key is set
 * (PageJudgeService), otherwise by the keyword rules below.
 */
import type { Product } from '../../contracts/index.js';

export const NEEDS = ['size', 'material', 'warmth', 'care', 'ingredients', 'lead_time'] as const;
export type Need = (typeof NEEDS)[number];

/** Catalog attribute keys that hold the true answer to each need (winter, cake and clothing packs). */
const NEED_ATTRIBUTES: Record<Need, string[]> = {
  size: ['size_rule', 'size', 'sizes', 'inseam_cm', 'garment_measurements', 'garment_length_cm', 'length', 'height', 'fit', 'fit_note', 'dimensions', 'serves'],
  material: ['material', 'fabric', 'wool', 'fill', 'sheerness'],
  warmth: ['rated_for', 'wind', 'water'],
  care: ['care', 'storage'],
  ingredients: ['allergens', 'gelling_agent', 'caffeine'],
  lead_time: ['lead_time_days'],
};

/** The needs a shopper can have about this product: those its attributes can answer. */
export function needsOf(product: Product): Need[] {
  const keys = Object.keys(product.attributes ?? {});
  return NEEDS.filter((n) => NEED_ATTRIBUTES[n].some((k) => keys.includes(k)));
}

/** Everything a shopper reads on a product page. */
export function shopperText(product: Product): string {
  return `Name: ${product.name}\nDescription: ${product.page.description ?? ''}`;
}

/** What the shopper wants to find out, in plain words (used in the model prompt). */
export const NEED_QUESTION: Record<Need, string> = {
  size: 'Which size should I take, and how does it fit?',
  material: 'What is it made of?',
  warmth: 'How warm is it, or what weather is it good for?',
  care: 'How do I wash, store or look after it?',
  ingredients: 'What is in it (allergens such as nuts, eggs, dairy, gelatine)?',
  lead_time: 'How many days ahead do I need to order it?',
};

/**
 * The question the page is judged against: the shopper's need, as far as the catalog can answer it. The seller of a
 * top whose catalog only says which grades contain wool (W01, W02, W05) can't say what the rest is made of, so for
 * those the material question is about wool; asking "what is it made of?" would leave the need unanswerable.
 */
export function needQuestion(product: Product, need: Need): string {
  const attributes = product.attributes ?? {};
  if (need === 'material' && 'wool' in attributes && !['material', 'fabric', 'fill', 'sheerness'].some((k) => k in attributes)) {
    return 'Does it contain wool?';
  }
  return NEED_QUESTION[need];
}

/**
 * What shoppers write when the page doesn't answer their need, in their own words ({name} = the product name).
 * Varied on purpose, so the agent's tagger is tested on real-looking questions rather than one template:
 * three of four mention the page in different ways ("says nothing", "the description doesn't…"), one is a plain question.
 * The plain ones are tagged `none` by the agent's keyword placeholder (it needs "description", "says", "stated" or
 * "means"); with three in four still mentioning the page, a 60-shopper W04 run still starts the loop.
 * Avoid words the tagger routes to other topics: change, swap, instead of, bundle, together, return, delivery, pickup.
 */
export const QUESTIONS: Record<Need, string[]> = {
  size: [
    "The description doesn't mention sizing. Which size should I get for {name}?",
    'Nothing on the page says how {name} fits. Does it run small?',
    "The description doesn't give measurements. I'm between sizes, what do you suggest?",
    "Hi, what size should I take in {name}? I'm usually an M.",
  ],
  material: [
    "The description doesn't say what {name} is made of. What's the fabric?",
    'What material is this? The page says nothing about it.',
    "Is it cotton or synthetic? I couldn't find it in the description.",
    'What is {name} made of?',
  ],
  warmth: [
    "How warm is {name}? The description doesn't give a temperature.",
    'The page says nothing about how warm it is. Is it enough for -5°C?',
    'Would this be warm enough for a ski trip? Nothing in the description about that.',
    'Is {name} warm enough for Japan in winter?',
  ],
  care: [
    "How do I wash {name}? The description doesn't mention care.",
    'Can it go in the washing machine? The page says nothing about washing.',
    "The description doesn't cover care. Can I tumble dry it?",
    'Can I machine wash {name}?',
  ],
  ingredients: [
    "Does {name} contain nuts? The description doesn't list ingredients.",
    'The page says nothing about allergens. Is it egg-free?',
    "Is there gelatine in it? I couldn't find ingredients in the description.",
    'Is {name} halal? Any nuts or eggs in it?',
  ],
  lead_time: [
    "How many days ahead do I need to order {name}? The description doesn't say.",
    'The page says nothing about lead time. Can I order today for Saturday?',
    'How early should I order? Nothing in the description about it.',
    'If I order {name} now, how soon can it be ready?',
  ],
};

/** The message a shopper sends about an unanswered need. `die` in [0, 1) picks the phrasing (the visit's phrasing die). */
export function questionText(need: Need, name: string, die = 0): string {
  const options = QUESTIONS[need];
  return options[Math.min(options.length - 1, Math.floor(die * options.length))].replaceAll('{name}', name);
}

/** Words that, in the name or description, answer each need. Deliberately strict: a vague line answers nothing. */
const ANSWERS: Record<Need, RegExp> = {
  // "sizes S to XL", "size chart", "fits true to size", "68 cm inseam"; not "the size of a water bottle"
  size: /\b(sizes?\s+(XXS|XS|S|M|L|XL|XXL|\d+)|sizing|size chart|size guide|true to size|between sizes|size (up|down)|inseam|measurements?|fits? (small|large|true|snug|loose|relaxed|regular))\b|\d\s?cm\b/i,
  // a named fibre ("linen blend", "wool-blend"), or down as a fill; not "soft fabric", "premium material", "dress up or down"
  material: /\b(fleece|wool|merino|cotton|polyester|nylon|spandex|elastane|acrylic|viscose|rayon|linen|silk|feathers?|made (of|from)|(duck|goose) down|down[- ](fill\w*|jacket|vest|coat|puffer))\b|\d+\s?% down\b/i,
  // "rated 0 to 10°C", "rated for -5"; not "top-rated"
  warmth: /°\s?C|\b(degrees?|rated (for|to|down to|-?\d)|windproof|waterproof|water[- ]resistant|warm (to|down to)|keeps you warm (to|in))\b/i,
  // storing it ("store flat", "store in the fridge"), not the shop ("available in store")
  care: /\b(wash|washable|washing|dry clean|tumble|iron|hand wash|storage|refrigerat\w*|fridge|chilled|room temperature|keeps? for|store (it |them )?(flat|away|folded|chilled|frozen|refrigerated|below|in (a|the) (fridge|freezer|cool|dry)))\b/i,
  // a named ingredient or allergen; not "the set contains two pairs"
  ingredients: /\b(allergens?|nuts?|peanuts?|gluten|dairy|milk|eggs?|soy|gelatine|agar|halal|caffeine|ingredients?)\b/i,
  lead_time: /\b\d+\s*days?\s*(ahead|in advance|before|notice)\b|\b(lead time|pre-?order|order \w+ (days? )?(ahead|in advance))\b/i,
};

/** Keyword judge: does the shopper-visible text answer the need? Pure and deterministic. */
export function keywordAnswers(text: string, need: Need): boolean {
  return ANSWERS[need].test(text);
}

/** Decides whether a product page answers a need. The simulator takes one of these; the default is keywordAnswers. */
export type PageJudge = (product: Product, need: Need) => boolean;
export const keywordJudge: PageJudge = (product, need) => keywordAnswers(shopperText(product), need);

/** The model's instructions for judging one (page, need). The page text is the only product data it sees. */
export function judgePrompt(text: string, need: Need, question = NEED_QUESTION[need]): { system: string; user: string } {
  return {
    system:
      'You judge an online product page from a shopper\'s point of view. The shopper reads only the text given. ' +
      'Say whether that text answers their question well enough that they would not need to ask the seller. ' +
      'Vague or general wording is not an answer. Do not use outside knowledge about the product. ' +
      'Reply with JSON only: {"answered": true|false, "quote": "<the exact words from the page that answer it, or empty>"}',
    user: `Shopper's question: ${question}\n\nProduct page:\n${text}`,
  };
}

/** Reads the model's reply. A "yes" counts only with a quote that really is on the page (no invented answers). */
export function parseJudgement(reply: string, text: string): { answered: boolean; quote: string | null } {
  try {
    const { answered, quote } = JSON.parse(reply) as { answered?: unknown; quote?: unknown };
    const q = typeof quote === 'string' ? quote.trim() : '';
    const onPage = q.length > 0 && text.toLowerCase().includes(q.toLowerCase());
    return { answered: answered === true && onPage, quote: onPage ? q : null };
  } catch {
    return { answered: false, quote: null };
  }
}

export const isNeed = (x: unknown): x is Need => typeof x === 'string' && (NEEDS as readonly string[]).includes(x);
