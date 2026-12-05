import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { LlmService } from '../common/llm.service.js';
import type { Product } from '../contracts/index.js';
import { judgePrompt, keywordAnswers, Need, needQuestion, parseJudgement, shopperText } from './logic/needs.js';

export interface PageAnswer { answered: boolean; quote: string | null; by: 'llm' | 'keywords' }

/**
 * Does a product page answer a shopper's need? Owner: Jing Min.
 * Asks the model once per (page text, need) and remembers the answer, so the simulated twins in arm A and arm B
 * see the same verdict for the same text, a run is repeatable, and a test costs a handful of calls, not one per shopper.
 * No key, or the call fails → the keyword rules (logic/needs.ts). The model sees only the shopper-visible text.
 */
@Injectable()
export class PageJudgeService {
  private readonly log = new Logger('PageJudge');
  private readonly cache = new Map<string, Promise<PageAnswer>>();

  constructor(private readonly llm: LlmService) {}

  answer(product: Product, need: Need): Promise<PageAnswer> {
    const text = shopperText(product);
    const question = needQuestion(product, need);
    const key = createHash('sha256').update(`${need}\n${question}\n${text}`).digest('hex');
    let hit = this.cache.get(key);
    if (!hit) {
      hit = this.judge(text, need, question);
      this.cache.set(key, hit);
    }
    return hit;
  }

  private async judge(text: string, need: Need, question: string): Promise<PageAnswer> {
    const byKeywords = (): PageAnswer => ({ answered: keywordAnswers(text, need), quote: null, by: 'keywords' });
    if (!this.llm.enabled) return byKeywords();
    try {
      const { system, user } = judgePrompt(text, need, question);
      const reply = await this.llm.chat([{ role: 'system', content: system }, { role: 'user', content: user }], { json: true });
      return { ...parseJudgement(reply, text), by: 'llm' };
    } catch (e) {
      this.log.warn(`model judge failed, using keywords: ${String(e)}`);
      return byKeywords();
    }
  }
}
