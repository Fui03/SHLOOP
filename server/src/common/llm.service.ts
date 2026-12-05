import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

/**
 * The only place that calls a model. Owner: Jing Min.
 * Unit tests replace this provider with a stub; never call the network in tests.
 * Uses the SoCLaaS Chat Completions endpoint through the OpenAI SDK.
 */
@Injectable()
export class LlmService {
  private client: OpenAI | null = null;
  private readonly apiKey = process.env.SOCLAAS_API_KEY?.trim();
  private readonly baseURL = process.env.SOCLAAS_BASE_URL?.trim() || 'https://soclaas-api.comp.nus.edu.sg/v1';
  readonly model = process.env.SHLOOP_MODEL?.trim() || 'x-test-2';

  get enabled(): boolean {
    return Boolean(this.apiKey);
  }

  async chat(messages: ChatMessage[], opts: { json?: boolean } = {}): Promise<string> {
    if (!this.apiKey) throw new Error('LLM disabled: set SOCLAAS_API_KEY');

    try {
      this.client ??= new OpenAI({ apiKey: this.apiKey, baseURL: this.baseURL, logLevel: 'off' });
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages,
        ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
      });
      return response.choices[0]?.message?.content ?? '';
    } catch (error) {
      // Callers may log this error. Provider response bodies can contain credentials.
      const status = error instanceof OpenAI.APIError ? error.status : undefined;
      throw new Error(status ? `SoCLaaS request failed (HTTP ${status})` : 'SoCLaaS request failed');
    }
  }
}
