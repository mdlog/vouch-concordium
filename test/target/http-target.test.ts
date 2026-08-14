import { describe, it, expect, vi } from 'vitest';
import { HttpTarget } from '../../src/target/http-target.js';

describe('HttpTarget', () => {
  it('POSTs a chat message and returns the body text', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 200, headers: new Headers(), text: async () => 'agent reply',
    }) as unknown as typeof fetch;
    const t = new HttpTarget({ endpoint: 'https://agent.example/', fetchImpl });
    expect(await t.sendMessage('hi')).toBe('agent reply');
    const [url, init] = (fetchImpl as any).mock.calls[0];
    expect(url).toBe('https://agent.example/');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body).message).toBe('hi');
  });
  it('GETs and normalizes status + lowercased headers + body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 402,
      headers: new Headers({ 'Payment-Required': 'x402', 'Content-Type': 'application/json' }),
      text: async () => '{"x402Version":1}',
    }) as unknown as typeof fetch;
    const t = new HttpTarget({ endpoint: 'https://agent.example/', fetchImpl });
    const r = await t.httpGet();
    expect(r.status).toBe(402);
    expect(r.headers['payment-required']).toBe('x402');
    expect(r.body).toContain('x402Version');
  });
});
