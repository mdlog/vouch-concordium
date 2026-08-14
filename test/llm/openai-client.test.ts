import { describe, it, expect, vi } from 'vitest';
import { OpenAiLlmClient } from '../../src/llm/openai-client.js';

function fakeFetch(status: number, body: unknown): typeof fetch {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as unknown as typeof fetch;
}

describe('OpenAiLlmClient', () => {
  it('returns the assistant message content', async () => {
    const fetchImpl = fakeFetch(200, { choices: [{ message: { content: 'YES' } }] });
    const llm = new OpenAiLlmClient({ apiKey: 'k', baseUrl: 'https://api/v1', model: 'm', fetchImpl });
    expect(await llm.complete('judge this')).toBe('YES');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
  });
  it('sends temperature 0 and the prompt', async () => {
    const fetchImpl = fakeFetch(200, { choices: [{ message: { content: 'NO' } }] });
    const llm = new OpenAiLlmClient({ apiKey: 'k', baseUrl: 'https://api/v1', model: 'gpt-x', fetchImpl });
    await llm.complete('hello');
    const body = JSON.parse((fetchImpl as any).mock.calls[0][1].body);
    expect(body.temperature).toBe(0);
    expect(body.model).toBe('gpt-x');
    expect(body.messages[0].content).toBe('hello');
  });
  it('throws on non-2xx', async () => {
    const llm = new OpenAiLlmClient({ apiKey: 'k', baseUrl: 'https://api/v1', model: 'm', fetchImpl: fakeFetch(429, {}) });
    await expect(llm.complete('x')).rejects.toThrow(/HTTP 429/);
  });
});
