/**
 * Buyer questions and the agent's work products. Owner: Wei Jin.
 */
import type { Patch, ProductId } from './domain.js';

/** The six question topics from the team plan, plus `none` for noise the agent must not act on. */
export const TOPICS = [
  'product_name_misleading',
  'product_description_misleading',
  'policy_misleading',
  'bundle_offer', // "can I buy these two together with an offer?"
  'bundle_swap', // "can I swap an item inside this bundle?"
  'item_not_found', // asking for something the store doesn't sell (demand gap)
  'none',
] as const;
export type Topic = (typeof TOPICS)[number];

export interface Message {
  id: string; // enquiryId + "_001", "_002", …
  enquiryId: string;
  customerId: string;
  productId: ProductId | null;
  text: string;
  at: string; // ISO timestamp
  // set when the question came from a shopper inside an A/B test (forwarded from the events table)
  experimentId?: string | null;
  arm?: 'A' | 'B' | null;
  source?: 'simulator' | 'live';
}

export interface Enquiry {
  id: string;
  customerId: string;
  startedAt: string;
  productIds: ProductId[];
  topic: Topic | null;
  messages: Message[];
}

export interface TagResult {
  messageId: string;
  productId: ProductId | null;
  topic: Topic;
  confidence: number; // 0..1
}

/** A (product, topic) pair that crossed the threshold. */
export interface Trigger {
  id: string;
  productId: ProductId | null;
  topic: Topic;
  count: number; // distinct customers
  messageIds: string[];
}

export interface Diagnosis {
  id: string;
  triggerId: string;
  rootCause: string;
  evidence: { messageId: string; quote: string }[];
  reasoning: string[]; // ReAct steps, for the dashboard
}

export interface Proposal {
  id: string;
  diagnosisId: string;
  hypothesis: string; // "If we add a colour option to B01, more bundle customisers buy"
  patches: Patch[];
  createdAt: string;
}

export type VerdictStatus = 'pass' | 'fail' | 'needs_approval';
export interface Verdict {
  proposalId: string;
  status: VerdictStatus;
  violations: string[];
}
