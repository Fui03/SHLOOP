/**
 * What the merchant dashboard shows. Owner: Wei Jin.
 */
import type { Topic } from './enquiry.js';

export interface DailyRevenue { date: string; revenue: number; orders: number }

export interface Overview {
  revenueByDay: DailyRevenue[];
  conversionRate: number;
  ctr: number;
  topicsByProduct: { productId: string | null; topic: Topic; count: number }[];
  demandGaps: { label: string; count: number; examples: string[] }[];
}
