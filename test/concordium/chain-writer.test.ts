import { describe, it, expect, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { AccountAddress, SequenceNumber, TransactionHash, buildBasicAccountSigner } from '@concordium/web-sdk';
import { GrpcChainWriter, type ChainClient } from '../../src/concordium/chain.js';
import type { CcdAccount } from '../../src/concordium/keys.js';

const addr = AccountAddress.fromBuffer(Uint8Array.from(randomBytes(32)).buffer);
const vouch: CcdAccount = { address: addr.address, accountAddress: addr, signer: buildBasicAccountSigner(randomBytes(32).toString('hex')), signKeyHex: '' };
const FINAL = { blockHash: 'bb'.repeat(32), summary: { transactionType: 'dataRegistered' } };

function client(over: Partial<Record<keyof ChainClient, unknown>> = {}) {
  const c = {
    getNextAccountNonce: vi.fn(async () => ({ nonce: SequenceNumber.create(5n), allFinal: true })),
    sendAccountTransaction: vi.fn(async () => TransactionHash.fromHexString('aa'.repeat(32))),
    waitForTransactionFinalization: vi.fn(async () => FINAL),
    getBlockItemStatus: vi.fn(async () => ({ status: 'finalized', outcome: FINAL })),
    ...over,
  };
  return c;
}
const writer = (c: ReturnType<typeof client>) => new GrpcChainWriter(c as unknown as ChainClient, 5_000, async () => {});
const data = new Uint8Array([1, 2, 3]);

describe('GrpcChainWriter', () => {
  it('submits once and returns the finalized outcome', async () => {
    const c = client();
    const out = await writer(c).registerData(vouch, data);
    expect(out).toMatchObject({ txHash: 'aa'.repeat(32), success: true });
    expect(c.sendAccountTransaction).toHaveBeenCalledTimes(1);
  });

  it('falls back to polling when the finalization stream hits its deadline', async () => {
    const statuses = [{ status: 'committed' }, { status: 'finalized', outcome: FINAL }];
    const c = client({
      waitForTransactionFinalization: vi.fn(async () => { throw new Error('DEADLINE_EXCEEDED'); }),
      getBlockItemStatus: vi.fn(async () => statuses.shift()),
    });
    expect((await writer(c).registerData(vouch, data)).success).toBe(true);
    expect(c.sendAccountTransaction).toHaveBeenCalledTimes(1);
  });

  it('does not resend a transaction the node already has', async () => {
    const c = client({ sendAccountTransaction: vi.fn(async () => { throw new Error('UNAVAILABLE'); }) });
    expect((await writer(c).registerData(vouch, data)).success).toBe(true);
    expect(c.sendAccountTransaction).toHaveBeenCalledTimes(1);
  });

  it('resends when the node never saw it, and gives up after three tries', async () => {
    let n = 0;
    const notFound = vi.fn(async () => { throw new Error('NOT_FOUND'); });
    const c = client({
      sendAccountTransaction: vi.fn(async () => { if (++n < 3) throw new Error('UNAVAILABLE'); return TransactionHash.fromHexString('cc'.repeat(32)); }),
      getBlockItemStatus: notFound,
    });
    expect((await writer(c).registerData(vouch, data)).txHash).toBe('cc'.repeat(32));
    expect(c.sendAccountTransaction).toHaveBeenCalledTimes(3);

    const dead = client({ sendAccountTransaction: vi.fn(async () => { throw new Error('UNAVAILABLE'); }), getBlockItemStatus: notFound });
    await expect(writer(dead).registerData(vouch, data)).rejects.toThrow('UNAVAILABLE');
    expect(dead.sendAccountTransaction).toHaveBeenCalledTimes(3);
  });
});
