import { describe, it, expect } from 'vitest';
import { RegistryClient } from '../../src/concordium/registry.js';
import { TESTNET } from '../../src/concordium/network.js';

const ok = (value: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(value) }] } }));

describe('RegistryClient resilience', () => {
  it('decodes a badge locally, without the network', async () => {
    const noNet = (async () => { throw new Error('network must not be used'); }) as unknown as typeof fetch;
    const r = new RegistryClient(TESTNET, noNet);
    expect(await r.parseTokenAddress('JyP9U6UDxsrDLriNzDVQR')).toEqual({ contract_index: 12802, contract_subindex: 0, token_id_u64: 1803 });
    await expect(r.parseTokenAddress('not-a-badge')).rejects.toThrow();
  });
  it('retries a transient MCP failure instead of surfacing it', async () => {
    let n = 0;
    const flaky = (async () => { n++; if (n === 1) throw new TypeError('fetch failed'); if (n === 2) return new Response('busy', { status: 503 }); return ok({ hello: 1 }); }) as unknown as typeof fetch;
    const r = new RegistryClient(TESTNET, flaky, { retryDelayMs: 1 });
    expect(await r.call('anything', {})).toEqual({ hello: 1 });
    expect(n).toBe(3);
  });
  it('does not retry a definitive 4xx', async () => {
    let n = 0;
    const bad = (async () => { n++; return new Response('no', { status: 400 }); }) as unknown as typeof fetch;
    await expect(new RegistryClient(TESTNET, bad, { retryDelayMs: 1 }).call('x', {})).rejects.toThrow(/HTTP 400/);
    expect(n).toBe(1);
  });
});
