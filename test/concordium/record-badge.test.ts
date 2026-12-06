import { describe, it, expect } from 'vitest';
import { anchorBytes, decodeRecord, encodeRecord, metadataKeyFor, toRecord } from '../../src/concordium/record.js';
import { verifyBadge, sha256Hex, endpointFromCard } from '../../src/concordium/badge.js';
import { mintedTokenId } from '../../src/concordium/chain.js';
import { TESTNET, BADGE_EXTENSION_URI } from '../../src/concordium/network.js';
import type { RegistryClient } from '../../src/concordium/registry.js';
import type { SecurityVerdict } from '../../src/types.js';

const verdict = { grade: 'F', score: 12, sha256: 'ab'.repeat(32), rubricVersion: '2026.12', timestamp: '2026-12-05T10:00:00.000Z' } as SecurityVerdict;

describe('verdict record', () => {
  it('round-trips through hex and stays small', () => {
    const rec = toRecord(verdict, { threshold: 75, anchorTx: 'cd'.repeat(32) });
    expect(rec).toMatchObject({ v: 1, g: 'F', s: 12, p: false, h: 'ab'.repeat(32), r: '2026.12', t: 1796464800 });
    expect(decodeRecord(encodeRecord(rec))).toEqual(rec);
    // the CIS-8004 contract rejects metadata values containing quote characters (reject -7208)
    const text = Buffer.from(encodeRecord(rec), 'hex').toString();
    expect(text).not.toMatch(/["']/);
    expect(text).toBe(`v=1;g=F;s=12;p=0;h=${'ab'.repeat(32)};r=2026.12;t=1796464800;a=${'cd'.repeat(32)}`);
    expect(decodeRecord('{"v":1,"g":"A","s":95,"p":true,"h":"x","r":"r","t":1}')?.g).toBe('A');
    expect(decodeRecord('garbage')).toBeNull();
    expect(metadataKeyFor('JyP9x')).toBe('audit:JyP9x');
  });
  it('builds a register_data anchor under 256 bytes', () => {
    const b = anchorBytes('JyP9YD4xeKhT2micPYUpL', verdict);
    expect(b.length).toBeLessThanOrEqual(256);
    expect(JSON.parse(Buffer.from(b).toString())).toMatchObject({ p: 'vouch/1', g: 'F', h: 'ab'.repeat(32) });
  });
});

describe('mintedTokenId', () => {
  it('reads the u64 token id from a CIS-2 Mint event', () => {
    const ev = Buffer.concat([Buffer.from([0xfe, 8]), Buffer.from('2a00000000000000', 'hex'), Buffer.from([1, 0])]).toString('hex');
    expect(mintedTokenId(['ff00', ev])).toBe(42n);
    expect(mintedTokenId(['ff00'])).toBeUndefined();
  });
});

describe('verifyBadge (five checks)', () => {
  const OWNER = '3owner';
  const badge = 'JyP9Good';
  const card = (over: Record<string, unknown> = {}) => JSON.stringify({
    name: 'Bot', url: 'https://bot.example/card.json',
    capabilities: { extensions: [{ uri: BADGE_EXTENSION_URI, params: {
      tokenAddress: `${TESTNET.caip2}/cis-2:${badge}`, owner: { account: `${TESTNET.caip2}:${OWNER}` },
    } }] },
    services: [{ name: 'A2A', endpoint: 'https://bot.example/a2a' }], x402Support: true, ...over,
  });
  const registry = (cardText: string, over: Record<string, unknown> = {}) => ({
    parseTokenAddress: async () => ({ contract_index: 12802, contract_subindex: 0, token_id_u64: 7 }),
    agentOf: async () => ({ network: 'testnet', token_address: badge, token_id: '7', owner_account: OWNER, status: 'Active',
      agent_uri: 'https://bot.example/card.json', metadata_hash_hex: sha256Hex(cardText), ...over }),
    checkBadge: async () => ({ badge_valid: true, issues: [] }),
  }) as unknown as RegistryClient;
  const fetchOf = (text: string) => (async () => new Response(text)) as unknown as typeof fetch;

  it('passes all five and reads the A2A endpoint from the pinned card', async () => {
    const text = card();
    const r = await verifyBadge(badge, { registry: registry(text), net: TESTNET, fetchImpl: fetchOf(text) });
    expect(r.checks.map((c) => c.passed)).toEqual([true, true, true, true, true]);
    expect(r.allPassed).toBe(true);
    expect(r).toMatchObject({ endpoint: 'https://bot.example/a2a', protocol: 'a2a-jsonrpc', x402Support: true });
  });
  it('fails "same bytes" when the served card was edited after pinning', async () => {
    const pinned = card();
    const served = card({ name: 'Bot (edited)' });
    const r = await verifyBadge(badge, { registry: registry(pinned), net: TESTNET, fetchImpl: fetchOf(served) });
    expect(r.checks.find((c) => c.id === 'same-bytes')?.passed).toBe(false);
    expect(r.allPassed).toBe(false);
  });
  it('fails "same owner" when the card claims someone else', async () => {
    const text = card();
    const r = await verifyBadge(badge, { registry: registry(text, { owner_account: '3someoneElse' }), net: TESTNET, fetchImpl: fetchOf(text) });
    expect(r.checks.find((c) => c.id === 'same-owner')?.passed).toBe(false);
  });
  it('fails "active" for a revoked agent, and "trusted registry" for a foreign contract', async () => {
    const text = card();
    const revoked = await verifyBadge(badge, { registry: registry(text, { status: 'Revoked' }), net: TESTNET, fetchImpl: fetchOf(text) });
    expect(revoked.checks.find((c) => c.id === 'active')?.passed).toBe(false);
    const foreign = { ...registry(text), parseTokenAddress: async () => ({ contract_index: 999, contract_subindex: 0, token_id_u64: 1 }) } as unknown as RegistryClient;
    const r = await verifyBadge(badge, { registry: foreign, net: TESTNET, fetchImpl: fetchOf(text) });
    expect(r.checks).toHaveLength(1);
    expect(r.allPassed).toBe(false);
  });
  it('prefers an A2A service, else a chat service', () => {
    expect(endpointFromCard({ services: [{ name: 'chat', endpoint: 'https://c' }] })).toEqual({ endpoint: 'https://c', protocol: 'vouch-simple' });
    expect(endpointFromCard({})).toEqual({});
  });
});
