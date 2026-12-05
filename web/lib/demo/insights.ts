/**
 * Demo buyer questions and agent suggestions for `npm run dev:web:fixtures`: what a month of the winter shop's
 * DMs might add up to. Shapes are the agent API's (`TopicCount`, `ProposalRow`); the texts are illustrative.
 */
import type { Overview } from '@contracts/index.js';
import type { ProposalRow, TopicCount } from '../api';
import { topicCounts } from '../questions';
import { DEMO_QUESTIONS } from './questions';

/** What the agent API reports for the demo questions: distinct customers per (product, topic). */
export const DEMO_TOPICS: TopicCount[] = topicCounts(DEMO_QUESTIONS);

export const DEMO_DEMAND_GAPS: Overview['demandGaps'] = [
  { label: 'Ski pants', count: 5, examples: ['Do you sell ski pants?', 'Got waterproof pants for snow?'] },
  { label: 'Kids thermals', count: 3, examples: ['Got kids thermal? My son 7 years old'] },
  { label: 'Snow boots', count: 2, examples: ['Any waterproof boots?'] },
];

const at = '2026-12-03T09:00:00+08:00';

export const DEMO_PROPOSALS: ProposalRow[] = [
  {
    proposal: {
      id: 'prop_b01_colour', diagnosisId: 'diag_b01', createdAt: at,
      hypothesis: '14 buyers asked to change the grey tops in the Thermal Duo, most often to black. The Duo only comes as grey + grey, so they leave or ask in DMs. Letting buyers pick each top’s colour (black + black included) should turn those questions into orders.',
      patches: [{
        id: 'patch_b01_colour', type: 'add_option_group', target: 'product:B01', sourceRefs: ['catalog:W01.page.option_groups.colour'],
        payload: { id: 'colour', label: 'Colour of each top', type: 'slots', count: 2, required: false, default: ['grey', 'grey'],
          values: [{ id: 'grey', label: 'Heather grey', surcharge: 0 }, { id: 'black', label: 'Black', surcharge: 0 }, { id: 'navy', label: 'Navy', surcharge: 0 }] },
      }],
    },
    verdict: { proposalId: 'prop_b01_colour', status: 'needs_approval', violations: [] },
  },
  {
    proposal: {
      id: 'prop_b02_socks', diagnosisId: 'diag_b02', createdAt: at,
      hypothesis: '6 buyers wanted knee-high socks in the Legs Warm Set instead of crew socks. Offering the swap at no extra charge keeps the set price and answers the question on the page.',
      patches: [{
        id: 'patch_b02_socks', type: 'add_option_group', target: 'product:B02', sourceRefs: ['catalog:W07', 'catalog:W08'],
        payload: { id: 'socks', label: 'Sock style', type: 'single', required: false, default: 'crew',
          values: [{ id: 'crew', label: 'Crew socks' }, { id: 'knee', label: 'Knee-high socks' }] },
      }],
    },
    verdict: { proposalId: 'prop_b02_socks', status: 'needs_approval', violations: [] },
  },
  {
    proposal: {
      id: 'prop_w04_size', diagnosisId: 'diag_w04', createdAt: at,
      hypothesis: '9 buyers were unsure whether “snug” means tight. A size table in cm on the leggings page should answer this before they DM.',
      patches: [{
        id: 'patch_w04_size', type: 'add_info_block', target: 'product:W04', sourceRefs: ['catalog:size_chart'],
        payload: { id: 'size_guide', title: 'Size guide (cm)', sourceRefs: ['catalog:size_chart'] },
      }],
    },
    verdict: { proposalId: 'prop_w04_size', status: 'pass', violations: [] },
  },
  {
    proposal: {
      id: 'prop_store_cutoff', diagnosisId: 'diag_store', createdAt: at,
      hypothesis: '8 buyers asked whether an order would arrive before their flight. A delivery cut-off notice, taken from your shipping policy, answers it up front.',
      patches: [{
        id: 'patch_store_cutoff', type: 'draft_policy', target: 'store', sourceRefs: ['policy:POL-SHIPPING', 'policy:POL-EXPRESS'],
        payload: { title: 'Order cut-off for travel dates', text: 'Order by 12pm for same-day express in the Klang Valley.' },
      }],
    },
    verdict: { proposalId: 'prop_store_cutoff', status: 'needs_approval', violations: [] },
  },
  {
    proposal: {
      id: 'prop_w14_claim', diagnosisId: 'diag_w14', createdAt: at,
      hypothesis: '5 buyers asked if the down jacket is waterproof. The first draft answered “fully waterproof”, which your catalog does not say.',
      patches: [{
        id: 'patch_w14_claim', type: 'add_faq', target: 'product:W14', sourceRefs: [],
        payload: { id: 'faq_waterproof', q: 'Is the down jacket waterproof?', a: 'Yes, fully waterproof.', sourceRefs: [] },
      }],
    },
    verdict: { proposalId: 'prop_w14_claim', status: 'fail', violations: ['Claim “fully waterproof” is not in the catalog for W14'] },
  },
];
