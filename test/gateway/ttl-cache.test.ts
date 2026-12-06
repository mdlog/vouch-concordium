import { describe, it, expect } from 'vitest';
import { TtlCache } from '../../src/gateway/ttl-cache.js';

describe('TtlCache', () => {
  it('shares one in-flight call and serves the result until it expires', async () => {
    let now = 0; let calls = 0;
    const c = new TtlCache<string>(1000, () => now);
    const load = async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return `v${calls}`; };
    const [a, b] = await Promise.all([c.get('k', load), c.get('k', load)]);
    expect([a, b, calls]).toEqual(['v1', 'v1', 1]);
    now = 999; expect(await c.get('k', load)).toBe('v1');
    now = 1001; expect(await c.get('k', load)).toBe('v2');
  });
  it('does not cache failures', async () => {
    const c = new TtlCache<string>(1000, () => 0);
    await expect(c.get('k', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await c.get('k', async () => 'ok')).toBe('ok');
  });
  it('can be invalidated (after a new verdict is recorded)', async () => {
    let n = 0; const c = new TtlCache<number>(1000, () => 0);
    await c.get('k', async () => ++n); c.delete('k');
    expect(await c.get('k', async () => ++n)).toBe(2);
  });
});

describe('TtlCache.refresh', () => {
  it('swaps in a fresh value only on success, never leaving a gap', async () => {
    let now = 0; const c = new TtlCache<string>(1000, () => now);
    await c.get('k', async () => 'old');
    await c.refresh('k', async () => { throw new Error('upstream down'); });
    expect(await c.get('k', async () => 'unused')).toBe('old');
    await c.refresh('k', async () => 'new');
    now = 900; expect(await c.get('k', async () => 'unused')).toBe('new');
  });
});
