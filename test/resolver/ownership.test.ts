import { describe, it, expect, vi } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { verifyOwnershipSignature, verifySelfAudit } from '../../src/resolver/ownership.js';
import { getNetwork } from '../../src/config.js';
import type { ReadClient } from '../../src/chain/erc8004.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const net = getNetwork('goat-testnet');
const nonce = 'vouch-challenge-abc123';

describe('verifyOwnershipSignature', () => {
  it('accepts a valid signature over the nonce', async () => {
    const signature = await account.signMessage({ message: nonce });
    expect(await verifyOwnershipSignature({ address: account.address, nonce, signature })).toBe(true);
  });
  it('rejects a signature over a different nonce', async () => {
    const signature = await account.signMessage({ message: 'other' });
    expect(await verifyOwnershipSignature({ address: account.address, nonce, signature })).toBe(false);
  });
});

describe('verifySelfAudit', () => {
  it('passes when signature is valid AND on-chain wallet matches', async () => {
    const signature = await account.signMessage({ message: nonce });
    const client: ReadClient = { readContract: vi.fn().mockResolvedValue(account.address) };
    expect(await verifySelfAudit(client, net, { agentId: '7', address: account.address, nonce, signature })).toBe(true);
  });
  it('fails when on-chain wallet differs', async () => {
    const signature = await account.signMessage({ message: nonce });
    const client: ReadClient = { readContract: vi.fn().mockResolvedValue('0x0000000000000000000000000000000000000000') };
    expect(await verifySelfAudit(client, net, { agentId: '7', address: account.address, nonce, signature })).toBe(false);
  });
});
