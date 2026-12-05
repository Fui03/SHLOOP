/**
 * The agent's view of the model: one JSON answer per call. Owner: Brian.
 * The real client is common/llm.service.ts (the only place that calls a model); tests pass a stub.
 */
import type { ChatMessage } from '../../common/llm.service.js';

export interface Llm {
  readonly enabled: boolean;
  chat(messages: ChatMessage[], opts?: { json?: boolean }): Promise<string>;
}

/** Ask for a JSON object and parse it. Throws if the model is off, fails, or answers with something that isn't JSON. */
export async function askJson<T>(llm: Llm, system: string, user: string): Promise<T> {
  if (!llm.enabled) throw new Error('model disabled');
  const raw = await llm.chat([{ role: 'system', content: system }, { role: 'user', content: user }], { json: true });
  return parseJson<T>(raw);
}

/** Parse a model's JSON answer, tolerating a ```json fence or text around the object. */
export function parseJson<T>(raw: string): T {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1)) as T;
    throw new Error('model answer is not JSON');
  }
}

/** At most `n` model calls at once (replays post hundreds of conversations). */
export function limiter(n: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((resolve) => queue.push(resolve));
    active++;
    try {
      return await job();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}
