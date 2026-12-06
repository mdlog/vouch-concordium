import { describe, it, expect } from 'vitest';
import { verdictSha256 } from '../../src/concordium/verdict.js';
import type { SecurityVerdict } from '../../src/types.js';

const base = {
  vouchVersion: '0.2.0', rubricVersion: '2026.12', mode: 'owner-commissioned', timestamp: '2026-12-06T00:00:00.000Z',
  target: { agentId: 'JyP9x', chain: 'concordium:testnet', endpoint: 'https://bot/a2a', communicationAddress: '3own' },
  probes: [], score: 39, grade: 'F', subscores: {}, summary: 's',
  commission: { payer: '3own', paymentTx: 'aa', amountMicroCcd: '5000000', scheme: 'x402-exact' },
} as SecurityVerdict;

describe('verdictSha256', () => {
  it('is unchanged by the fields added after signing (so a stored verdict verifies)', () => {
    const sha = verdictSha256(base);
    const stored = { ...base, sha256: sha, signer: '3vouch', ccdSignature: '{}', feedbackHash: `0x${sha}`, reportURI: 'https://r', onchain: { network: 'testnet' } } as SecurityVerdict;
    expect(verdictSha256(stored)).toBe(sha);
  });
  it('covers the commission (who paid, in which tx)', () => {
    expect(verdictSha256({ ...base, commission: { ...base.commission!, paymentTx: 'bb' } })).not.toBe(verdictSha256(base));
  });
});
