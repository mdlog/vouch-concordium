import { describe, it, expect, vi, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { AccountAddress, CcdAmount, SequenceNumber, buildBasicAccountSigner } from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import {
  PaidLedger, WalletCheckout, decodeMemo, encodeMemo, memoText, parseMemo, type CheckoutChain, type FinalizedTransfer,
} from '../../src/concordium/checkout.js';
import { createCcdServer } from '../../src/gateway/ccd-server.js';
import { TESTNET } from '../../src/concordium/network.js';
import { FileReportStore } from '../../src/attestation/report-store.js';
import type { BadgeReport } from '../../src/concordium/badge.js';

const addr = () => AccountAddress.fromBuffer(Uint8Array.from(randomBytes(32)).buffer).address;
const OWNER = addr();
const VOUCH = addr();
const SPONSOR_ADDR = addr();
const sponsor = {
  address: SPONSOR_ADDR,
  accountAddress: AccountAddress.fromBase58(SPONSOR_ADDR),
  signer: buildBasicAccountSigner(randomBytes(32).toString('hex')),
};
const BADGE = 'JyP9U6UDxsrDLriNzDVQR';
const HASH = 'ab'.repeat(32);

function checkout(result: FinalizedTransfer | (() => FinalizedTransfer), ledger = new PaidLedger()) {
  const chain: CheckoutChain = {
    nextNonce: vi.fn(async () => SequenceNumber.create(7n)),
    finalized: vi.fn(async () => (typeof result === 'function' ? result() : result)),
  };
  return { co: new WalletCheckout({ chain, sponsor, payTo: VOUCH, priceMicroCcd: '5000000', ledger }), chain };
}

const paid = (over: Partial<Extract<FinalizedTransfer, { ok: true }>> = {}): FinalizedTransfer => ({
  ok: true, txHash: HASH, sender: OWNER, to: VOUCH, amountMicroCcd: '5000000',
  memo: memoText(BADGE, 'a1b2c3d4e5f6'), sponsor: SPONSOR_ADDR, ...over,
});

describe('checkout memo', () => {
  it('round-trips through CBOR text, short and long', () => {
    for (const t of ['hi', memoText(BADGE, 'a1b2c3d4e5f6')]) expect(decodeMemo(Buffer.from(encodeMemo(t)).toString('hex'))).toBe(t);
  });
  it('names the badge, and nothing else parses', () => {
    expect(parseMemo(memoText(BADGE, 'a1b2c3d4e5f6'))).toEqual({ badge: BADGE, ref: 'a1b2c3d4e5f6' });
    expect(parseMemo('vouch-audit:not a badge:a1b2c3d4')).toBeUndefined();
    expect(parseMemo('coffee')).toBeUndefined();
    expect(parseMemo(undefined)).toBeUndefined();
  });
});

describe('WalletCheckout.quote', () => {
  it('builds a sponsor-signed transfer from the owner to Vouch that the wallet can parse', async () => {
    const { co } = checkout(paid());
    const q = await co.quote(OWNER, BADGE);
    // what the page receives, and what it hands to Transaction.signableFromJSON
    const t = Transaction.signableFromJSON(JSON.parse(JSON.stringify(q.transaction))) as Transaction.Signable;
    expect(t.version).toBe(1);
    expect(t.header.sender.address).toBe(OWNER);
    expect(t.header.nonce.value).toBe(7n);
    expect((t.header as { sponsor?: { account: AccountAddress.Type } }).sponsor?.account.address).toBe(SPONSOR_ADDR);
    const p = t.payload as unknown as { toAddress: AccountAddress.Type; amount: CcdAmount.Type; memo: { data: Buffer } };
    expect(p.toAddress.address).toBe(VOUCH);
    expect(String(CcdAmount.toMicroCcd(p.amount))).toBe('5000000');
    expect(decodeMemo(Buffer.from(p.memo.data).toString('hex'))).toBe(q.memo);
    expect(parseMemo(q.memo)?.badge).toBe(BADGE);
    expect(Object.keys((t as { signatures: { sponsor?: object } }).signatures.sponsor ?? {})).not.toHaveLength(0);
    expect(q).toMatchObject({ amountMicroCcd: '5000000', payTo: VOUCH, sponsor: SPONSOR_ADDR });
  });

  it('refuses a malformed badge', async () => {
    await expect(checkout(paid()).co.quote(OWNER, 'nope')).rejects.toThrow(/token address/);
  });
});

describe('WalletCheckout.confirm', () => {
  it('accepts a finalized transfer Vouch sponsored, once', async () => {
    const { co } = checkout(paid());
    const r = await co.confirm(HASH);
    expect(r).toEqual({ ok: true, payment: { badge: BADGE, sender: OWNER, amountMicroCcd: '5000000', txHash: HASH } });
    expect(await co.confirm(HASH)).toMatchObject({ ok: false, reason: expect.stringMatching(/already/) });
  });

  it('rejects transfers Vouch did not issue, that pay the wrong account or amount, or name no audit', async () => {
    const cases: [Partial<Extract<FinalizedTransfer, { ok: true }>>, RegExp][] = [
      [{ sponsor: undefined }, /not sponsored by Vouch/],
      [{ sponsor: addr() }, /not sponsored by Vouch/],
      [{ to: addr() }, /not to Vouch/],
      [{ amountMicroCcd: '1' }, /costs 5000000/],
      [{ memo: 'thanks' }, /memo/],
    ];
    for (const [over, why] of cases) {
      expect(await checkout(paid(over)).co.confirm(HASH)).toMatchObject({ ok: false, reason: expect.stringMatching(why) });
    }
  });

  it('passes on chain failures and malformed hashes without claiming', async () => {
    const ledger = new PaidLedger();
    expect(await checkout({ ok: false, reason: 'the transfer was rejected on chain' }, ledger).co.confirm(HASH)).toMatchObject({ ok: false });
    expect(ledger.has(HASH)).toBe(false);
    expect(await checkout(paid()).co.confirm('xyz')).toMatchObject({ ok: false, reason: 'not a transaction hash' });
  });

  it('remembers used payments across restarts', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'vouch-ledger-')), 'paid.json');
    expect((await checkout(paid(), new PaidLedger(file)).co.confirm(HASH)).ok).toBe(true);
    expect(await checkout(paid(), new PaidLedger(file)).co.confirm(HASH)).toMatchObject({ ok: false, reason: expect.stringMatching(/already/) });
  });
});

describe('POST /api/checkout/quote', () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

  const report: BadgeReport = {
    badge: BADGE, allPassed: true, endpoint: 'https://bot.example/a2a', protocol: 'a2a-jsonrpc', checks: [],
    record: { network: 'testnet', token_address: BADGE, token_id: '1803', owner_account: OWNER, status: 'Active' },
  };

  async function start() {
    const dir = await mkdtemp(join(tmpdir(), 'vouch-ccd-http-'));
    const app = createCcdServer({
      net: TESTNET, state: () => undefined, cardBytes: () => undefined, registry: {} as never,
      verifyBadge: async () => report, store: new FileReportStore(dir, 'http://x'), shopbotLlm: async () => 'ok',
      priceMicroCcd: '5000000', publicDir: dir, warmCaches: false,
      service: {} as never, checkout: checkout(paid()).co,
    });
    server = app.listen(0);
    await new Promise((r) => server!.once('listening', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  it('sponsors a transfer only for the agent owner', async () => {
    const post = await start();
    const stranger = await post('/api/checkout/quote', { badge: BADGE, account: addr() });
    expect(stranger.status).toBe(403);
    expect(await stranger.json()).toMatchObject({ owner: OWNER });
    const owner = await post('/api/checkout/quote', { badge: BADGE, account: OWNER });
    expect(owner.status).toBe(200);
    expect(await owner.json()).toMatchObject({ payTo: VOUCH, sponsor: SPONSOR_ADDR, amountMicroCcd: '5000000' });
  });

  it('validates input before touching the chain', async () => {
    const post = await start();
    expect((await post('/api/checkout/quote', { badge: 'x', account: OWNER })).status).toBe(400);
    expect((await post('/api/checkout/quote', { badge: BADGE, account: 'x' })).status).toBe(400);
    expect((await post('/api/checkout/run', { txHash: 'x' })).status).toBe(400);
  });
});
