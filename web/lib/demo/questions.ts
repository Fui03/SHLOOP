/**
 * Demo buyer questions for `npm run dev:web:fixtures`: a month of DMs to the winter shop, already tagged.
 * Illustrative texts, not from data/. A line starting with "+ " is a follow-up from the previous buyer.
 */
import type { LoggedEvent, Topic } from '@contracts/index.js';
import { addDays } from '../metrics';
import type { Question } from '../questions';

const BANK: Record<string, Partial<Record<Topic, string[]>>> = {
  B01: {
    bundle_swap: [
      'Can the Duo be black + black instead of grey?',
      'Boleh tukar satu top jadi hitam?',
      'One grey one black can or not?',
      '+ If cannot, can I buy 2 black separately at the same price?',
      'Can I change both tops to navy?',
      'Hi, Thermal Duo got other colour? Grey a bit dull for my photos 😅',
      'Can swap one Warm top to Extra Warm? I pay the difference',
      'Want 2 black tops for my husband, can use the Duo price?',
      'Duo can mix sizes? One M one L',
      'Is white available in the duo?',
      'Black black combo available? Going Hokkaido next week',
      'Can I get one grey and one beige in the Thermal Duo?',
      'Sis can I swap the grey to black, grey shows sweat stain',
      'Any chance to get the Duo in navy + grey?',
      'Can I choose colour for the Thermal Duo or only grey?',
    ],
    product_name_misleading: [
      '“Duo” means two different colours right?',
      'Thermal Duo is 2 tops or 1 top 1 bottom?',
      'Duo means for couple? Got men and women size?',
      'Warm tops means the Warm grade or just warm?',
    ],
  },
  B02: {
    bundle_swap: [
      'Can the socks in the set be knee-high instead?',
      'Swap one pair of socks to beige?',
      'Can change the crew socks to ankle socks?',
      'Can I swap socks for a neck warmer?',
      'Knee-high instead of crew possible? Wearing boots',
      '+ I don’t mind top up a bit',
      'Can both socks be grey?',
    ],
    product_description_misleading: [
      'Leggings in the set is full length or ankle?',
      'Is the leggings in the set the fleece-lined one?',
      'Socks size follow leggings size ah?',
      'Is this set for men also?',
      '2 pairs socks same colour or different?',
    ],
  },
  B03: {
    product_description_misleading: [
      'Which one is the Light top? Can I choose the colour?',
      'Light top warm enough for Seoul in Nov?',
      'What’s the difference between Warm and Light, thickness?',
      'Is the Warm top black and Light top grey always?',
      'Can wear the Light top alone in 5°C?',
      'Layer Duo means wear both together?',
      'Both tops same size?',
    ],
    bundle_swap: [
      'Can swap the Light top for another Warm?',
      'Can both be black?',
      'Swap Light to Extra Warm, I top up?',
    ],
  },
  B04: {
    bundle_swap: [
      'Can I swap the gloves for hand warmers?',
      'Replace beanie with neck warmer?',
      'Can the top be turtleneck instead of crew?',
      'Swap the leggings for men’s long johns? For my husband',
      'Can change socks to knee-high?',
    ],
    product_description_misleading: [
      'Head-to-Toe set enough for -10°C Harbin?',
      'Does the set include a jacket?',
    ],
  },
  W01: {
    product_name_misleading: [
      'Thermal crew top is for -10°C or not?',
      'Crew top means round neck?',
      'Is this the same as heattech?',
    ],
  },
  W02: {
    product_description_misleading: [
      'Turtleneck itchy or not at the neck?',
      'Which warmth grade is the turtleneck?',
    ],
  },
  W03: {
    product_name_misleading: [
      'Long thermal top means long sleeve or long body?',
      'Thumb holes can fold away?',
    ],
  },
  W04: {
    product_description_misleading: [
      'Snug means very tight ah? I usually wear S',
      'Got size chart in cm?',
      '155cm 43kg wear S or M?',
      'Fleece inside will shed?',
      '+ Can wash in machine?',
      'See-through when squat?',
      'Ankle length or full length better for Japan?',
      'Pregnant 5 months can wear M?',
      'Waist got drawstring?',
      'Is this thick enough to wear without jeans?',
    ],
    bundle_offer: [
      'If I buy leggings + 2 socks any discount?',
      'Leggings with the turtleneck got bundle price?',
      'Buy 2 leggings cheaper?',
      'Leggings + crew top got set price?',
      'Family of 4 buying leggings, any deal?',
      'Leggings and gloves together got discount?',
    ],
  },
  W05: {
    product_description_misleading: [
      'Long johns can wear under jeans? Not too bulky?',
      'Got fly opening?',
    ],
    bundle_offer: ['Can I buy the long johns and crew socks together as a set?'],
  },
  W06: {
    bundle_offer: [
      'Buy 3 pairs socks cheaper?',
      'Socks got 5-pair pack?',
      'Buy ankle socks with the Duo got discount?',
      'Any bundle for socks + beanie?',
      'Mix 3 colours socks any deal?',
      'Buy 10 pairs for my tour group, price?',
    ],
  },
  W08: { product_description_misleading: ['Knee-high socks will slide down?'] },
  W09: {
    bundle_offer: ['Beanie + gloves combo price?', 'Beanie and neck warmer together cheaper?'],
  },
  W10: {
    product_description_misleading: [
      'Touchscreen works on all fingers or only thumb?',
      'Gloves warm enough for snow?',
      'Size M fits small hands?',
    ],
  },
  W11: { product_description_misleading: ['Neck warmer can pull over nose?'] },
  W12: {
    policy_misleading: ['Can bring hand warmers on flight?', 'Hand warmers expired already can still use?'],
  },
  W13: {
    product_description_misleading: ['Fleece jacket can wear alone in 5°C?', 'Fleece jacket pills after wash?'],
  },
  W14: {
    product_description_misleading: [
      'Is the down jacket waterproof?',
      'Can fold into backpack?',
      'Down jacket enough for -5°C?',
      '+ What if snowing, will it get wet?',
      'Real down or synthetic?',
      'Hood can remove?',
    ],
  },
  '': {
    policy_misleading: [
      'Order today can reach before my Friday flight?',
      'Same-day delivery to Puchong got or not?',
      'Can self pickup?',
      'Ship to Kuching how many days?',
      'Wrong size can exchange?',
      '+ Who pays the postage for exchange?',
      'Order at night still count as today?',
      'Got COD?',
      'Express delivery cut-off time?',
    ],
    item_not_found: [
      'Do you sell ski pants?',
      'Got kids thermal?',
      'Any waterproof boots?',
      'Got snow gloves, the thick type?',
      'Kids size thermal for 7 years old?',
      'Got waterproof pants for snow?',
      'Do you sell ear muffs?',
      'Any thermal for babies?',
      'Got ski goggles?',
      'Sell snow boots?',
    ],
  },
};

const START = '2026-11-04';

function build(): Question[] {
  const out: Question[] = [];
  let n = 0;
  let customer = 100;
  for (const [productId, topics] of Object.entries(BANK)) {
    for (const [topic, texts] of Object.entries(topics) as [Topic, string[]][]) {
      texts.forEach((raw, i) => {
        const followUp = raw.startsWith('+ ');
        if (!followUp) customer++;
        n++;
        const day = addDays(START, (n * 7 + i * 3) % 30);
        const hh = String(9 + ((n * 5) % 13)).padStart(2, '0');
        const mm = String((n * 17 + (followUp ? 6 : 0)) % 60).padStart(2, '0');
        out.push({
          id: `eq_${String(n).padStart(3, '0')}_001`, productId: productId || null, topic,
          text: followUp ? raw.slice(2) : raw, customerId: `c_${customer}`, at: `${day}T${hh}:${mm}:00+08:00`,
        });
      });
    }
  }
  return out;
}

export const DEMO_QUESTIONS: Question[] = build();

/** The same questions as the event log records them. */
export function demoQuestionLog(): LoggedEvent[] {
  return DEMO_QUESTIONS.map((q, i) => ({
    seq: i + 1, at: q.at, name: 'agent.message.tagged',
    payload: {
      message: { id: q.id, enquiryId: q.id.slice(0, -4), customerId: q.customerId, productId: q.productId, text: q.text, at: q.at },
      tag: { messageId: q.id, productId: q.productId, topic: q.topic, confidence: 0.9 },
    },
  }));
}
