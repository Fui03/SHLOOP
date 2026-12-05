import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LlmService } from './llm.service.js';

describe('LlmService', () => {
  const messages = [{ role: 'user', content: 'Reply with JSON.' }] as const;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('SOCLAAS_API_KEY', 'test-soclaas-key');
    vi.stubEnv('SOCLAAS_BASE_URL', undefined);
    vi.stubEnv('SHLOOP_MODEL', undefined);
    vi.stubEnv('OPENAI_API_KEY', 'test-openai-key');
    vi.stubEnv('OPENAI_BASE_URL', 'https://openai.example.invalid/v1');
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('uses the SoCLaaS endpoint, key and default model in JSON mode', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{"ok":true}' } }] }));

    const llm = new LlmService();
    expect(llm.enabled).toBe(true);
    await expect(llm.chat([...messages], { json: true })).resolves.toBe('{"ok":true}');

    const [url, request] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://soclaas-api.comp.nus.edu.sg/v1/chat/completions');
    expect(new Headers(request?.headers).get('authorization')).toBe('Bearer test-soclaas-key');
    expect(JSON.parse(String(request?.body))).toEqual({
      model: 'x-test-2',
      messages,
      response_format: { type: 'json_object' },
    });
  });

  it('accepts overrides for the SoCLaaS endpoint and model', async () => {
    vi.stubEnv('SOCLAAS_BASE_URL', 'https://soclaas.example.invalid/v1');
    vi.stubEnv('SHLOOP_MODEL', 'example-model');
    fetchMock.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'OK' } }] }));

    await expect(new LlmService().chat([...messages])).resolves.toBe('OK');

    const [url, request] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://soclaas.example.invalid/v1/chat/completions');
    expect(JSON.parse(String(request?.body))).toEqual({ model: 'example-model', messages });
  });

  it('stays disabled when only an OpenAI key is set', async () => {
    vi.stubEnv('SOCLAAS_API_KEY', ' ');

    const llm = new LlmService();
    expect(llm.enabled).toBe(false);
    await expect(llm.chat([...messages])).rejects.toThrow('LLM disabled: set SOCLAAS_API_KEY');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps provider response bodies out of errors that callers may log', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(
      { error: { message: 'Invalid key: test-soclaas-key' } },
      { status: 401 },
    ));

    await expect(new LlmService().chat([...messages])).rejects.toThrow(/^SoCLaaS request failed \(HTTP 401\)$/);
  });
});
