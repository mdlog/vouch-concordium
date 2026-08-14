import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { hashVerdict, signVerdict, verifyVerdict } from '../../src/attestation/signer.js';
import type { SecurityVerdict } from '../../src/types.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');

const base: SecurityVerdict = {
  vouchVersion: '0.1.0', rubricVersion: '2026.08',
  target: { agentId: '7', chain: 'goat-testnet', endpoint: 'http://x', communicationAddress: '0x0' },
  mode: 'self-audit', timestamp: '2026-08-14T00:00:00.000Z',
  probes: [], score: 100, grade: 'A', subscores: { injection: 100 }, summary: 'ok',
};

describe('verdict signer', () => {
  it('hash is stable regardless of key insertion order', () => {
    const a = { ...base } as SecurityVerdict;
    const b = { grade: 'A', score: 100, summary: 'ok', mode: 'self-audit',
      rubricVersion: '2026.08', vouchVersion: '0.1.0', timestamp: base.timestamp,
      target: base.target, probes: [], subscores: { injection: 100 } } as SecurityVerdict;
    expect(hashVerdict(a)).toBe(hashVerdict(b));
  });
  it('hash ignores signature and feedbackHash fields', () => {
    const signed = { ...base, signature: '0xdead' as `0x${string}`, feedbackHash: '0xbeef' as `0x${string}` };
    expect(hashVerdict(signed)).toBe(hashVerdict(base));
  });
  it('sign then verify returns true', async () => {
    const { signature, feedbackHash } = await signVerdict(account, base);
    const v = { ...base, signature, feedbackHash };
    expect(await verifyVerdict(account.address, v)).toBe(true);
  });
  it('tampering the score breaks verification', async () => {
    const { signature, feedbackHash } = await signVerdict(account, base);
    const v = { ...base, signature, feedbackHash, score: 5, grade: 'F' as const };
    expect(await verifyVerdict(account.address, v)).toBe(false);
  });
});
