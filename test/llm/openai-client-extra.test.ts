import { describe, it, expect } from 'vitest';
import { OpenAiLlmClient } from '../../src/llm/openai-client.js';
import { chatWithSystem } from '../../src/demo/shopbot.js';

const capture = () => {
  const bodies: any[] = [];
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
  }) as unknown as typeof fetch;
  return { bodies, fetchImpl };
};

describe('extra request fields', () => {
  it('judge client sends configured extra fields (e.g. reasoning_effort for local thinking models)', async () => {
    const { bodies, fetchImpl } = capture();
    await new OpenAiLlmClient({ apiKey: '', baseUrl: 'http://x', model: 'm', extraBody: { reasoning_effort: 'none' }, fetchImpl }).complete('hi');
    expect(bodies[0]).toMatchObject({ model: 'm', temperature: 0, reasoning_effort: 'none' });
  });
  it('ShopBot chat sends them too', async () => {
    const { bodies, fetchImpl } = capture();
    await chatWithSystem({ apiKey: '', baseUrl: 'http://x', model: 'm', extraBody: { reasoning_effort: 'none' }, fetchImpl })('sys', 'hi');
    expect(bodies[0]).toMatchObject({ reasoning_effort: 'none' });
  });
});
