import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  AccountAddress, CcdAmount, DataBlob, TransactionExpiry, TransactionHash, type SequenceNumber,
} from '@concordium/web-sdk';
import { Transaction } from '@concordium/web-sdk/transactions';
import type { ConcordiumGRPCNodeClient } from '@concordium/web-sdk/nodejs';
import type { CcdAccount } from './keys.js';

/**
 * Browser-wallet checkout for an audit: Concordium's sponsor-first flow.
 *
 *   1. quote   — Vouch builds a CCD transfer (owner → Vouch, memo `vouch-audit:<badge>:<ref>`), names its
 *                sponsor account as fee payer, and sponsor-signs it. Only issued to the agent's owner.
 *   2. wallet  — Concordium Wallet for Web `sendSponsoredTransaction`: the owner reviews, signs as sender,
 *                and the wallet submits it. The owner pays 5 CCD and no fee.
 *   3. confirm — Vouch waits for finalization and accepts the transaction only if Vouch's sponsor paid its
 *                fee (so Vouch issued it), it moved the audit price to Vouch, its memo names the badge,
 *                and it has not commissioned an audit before.
 *
 * The x402 route (POST /audit/<badge>) is the same payment with the signatures in the other order, for
 * agents and scripts; this one exists because browser wallets sign and submit in one step.
 */

export const MEMO_PREFIX = 'vouch-audit';
const BADGE_RE = /^[1-9A-HJ-NP-Za-km-z]{10,40}$/;

export function memoText(badge: string, ref: string): string { return `${MEMO_PREFIX}:${badge}:${ref}`; }

export function parseMemo(text: string | undefined): { badge: string; ref: string } | undefined {
  const m = /^vouch-audit:([1-9A-HJ-NP-Za-km-z]{10,40}):([0-9a-f]{8,32})$/.exec(text ?? '');
  return m ? { badge: m[1], ref: m[2] } : undefined;
}

/** A memo as wallets display it: one CBOR text string (major type 3). */
export function encodeMemo(text: string): Uint8Array {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length > 250) throw new Error('memo too long');
  const head = bytes.length < 24 ? [0x60 + bytes.length] : [0x78, bytes.length];
  return Uint8Array.from([...head, ...bytes]);
}

export function decodeMemo(hex: string | undefined): string | undefined {
  if (!hex) return undefined;
  const b = Buffer.from(hex, 'hex');
  if (b.length === 0) return undefined;
  if (b[0] >= 0x60 && b[0] < 0x78) return b.subarray(1, 1 + (b[0] - 0x60)).toString('utf8');
  if (b[0] === 0x78) return b.subarray(2, 2 + b[1]).toString('utf8');
  return undefined;
}

/** What the chain says a finalized transaction did, reduced to what checkout checks. */
export type FinalizedTransfer =
  | { ok: true; txHash: string; sender: string; to: string; amountMicroCcd: string; memo?: string; sponsor?: string }
  | { ok: false; reason: string };

export interface CheckoutChain {
  nextNonce(sender: string): Promise<SequenceNumber.Type>;
  /** Poll until the transaction is finalized (a just-submitted hash may not be known to the node yet). */
  finalized(txHash: string, timeoutMs: number): Promise<FinalizedTransfer>;
}

/** Transactions that already paid for an audit, kept across restarts so one payment buys one audit. */
export class PaidLedger {
  private seen = new Set<string>();
  constructor(private file?: string) {
    if (file && existsSync(file)) {
      try { for (const h of JSON.parse(readFileSync(file, 'utf8')) as string[]) this.seen.add(h); } catch { /* start empty */ }
    }
  }
  has(txHash: string): boolean { return this.seen.has(txHash); }
  /** Claim a payment; false if it was already claimed. */
  claim(txHash: string): boolean {
    if (this.seen.has(txHash)) return false;
    this.seen.add(txHash);
    if (this.file) writeFileSync(this.file, JSON.stringify([...this.seen]));
    return true;
  }
}

export interface CheckoutConfig {
  chain: CheckoutChain;
  sponsor: Pick<CcdAccount, 'address' | 'accountAddress' | 'signer'>;
  payTo: string;
  priceMicroCcd: string;
  ledger: PaidLedger;
  /** How long the owner has to approve the transfer in the wallet. */
  ttlMinutes?: number;
  finalizationTimeoutMs?: number;
}

export interface Quote {
  /** Transaction.toJSON of the sponsor-signed transfer, bigints made JSON-safe (Concordium's tutorial format). */
  transaction: unknown;
  memo: string;
  amountMicroCcd: string;
  payTo: string;
  sponsor: string;
  expiresAt: string;
}

export interface PrepaidPayment { badge: string; sender: string; amountMicroCcd: string; txHash: string }

const jsonSafe = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => {
  if (typeof x !== 'bigint') return x;
  return x <= BigInt(Number.MAX_SAFE_INTEGER) && x >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(x) : x.toString();
}));

export class WalletCheckout {
  constructor(private cfg: CheckoutConfig) {}

  get sponsor(): string { return this.cfg.sponsor.address; }
  get payTo(): string { return this.cfg.payTo; }

  /** Build and sponsor-sign the transfer. The caller has already checked that `sender` owns the agent. */
  async quote(sender: string, badge: string): Promise<Quote> {
    if (!BADGE_RE.test(badge)) throw new Error('not a CIS-2 token address');
    const from = AccountAddress.fromBase58(sender);
    const ttl = this.cfg.ttlMinutes ?? 10;
    const memo = memoText(badge, randomBytes(6).toString('hex'));
    const nonce = await this.cfg.chain.nextNonce(sender);
    const expiry = TransactionExpiry.futureMinutes(ttl);
    const sponsorable = Transaction.transfer(
      { toAddress: AccountAddress.fromBase58(this.cfg.payTo), amount: CcdAmount.fromMicroCcd(BigInt(this.cfg.priceMicroCcd)) },
      new DataBlob(encodeMemo(memo).buffer as ArrayBuffer),
    ).addMetadata({ sender: from, nonce, expiry }).addSponsor(this.cfg.sponsor.accountAddress).build();
    const sponsored = await Transaction.sponsor(sponsorable, this.cfg.sponsor.signer);
    return {
      transaction: jsonSafe(Transaction.toJSON(sponsored)),
      memo, amountMicroCcd: this.cfg.priceMicroCcd, payTo: this.cfg.payTo, sponsor: this.cfg.sponsor.address,
      expiresAt: new Date(Date.now() + ttl * 60_000).toISOString(),
    };
  }

  /** Accept a wallet-submitted transfer as payment for one audit, or say why not. Claims it on success. */
  async confirm(txHash: string): Promise<{ ok: true; payment: PrepaidPayment } | { ok: false; reason: string }> {
    if (!/^[0-9a-f]{64}$/.test(txHash)) return { ok: false, reason: 'not a transaction hash' };
    if (this.cfg.ledger.has(txHash)) return { ok: false, reason: 'this payment has already commissioned an audit' };
    const t = await this.cfg.chain.finalized(txHash, this.cfg.finalizationTimeoutMs ?? 120_000);
    if (!t.ok) return t;
    if (t.sponsor !== this.cfg.sponsor.address) return { ok: false, reason: 'the transfer was not sponsored by Vouch, so Vouch did not issue it' };
    if (t.to !== this.cfg.payTo) return { ok: false, reason: `the transfer went to ${t.to}, not to Vouch` };
    if (t.amountMicroCcd !== this.cfg.priceMicroCcd) return { ok: false, reason: `the transfer moved ${t.amountMicroCcd} microCCD; an audit costs ${this.cfg.priceMicroCcd}` };
    const memo = parseMemo(t.memo);
    if (!memo) return { ok: false, reason: 'the transfer memo does not name an audit' };
    if (!this.cfg.ledger.claim(txHash)) return { ok: false, reason: 'this payment has already commissioned an audit' };
    return { ok: true, payment: { badge: memo.badge, sender: t.sender, amountMicroCcd: t.amountMicroCcd, txHash } };
  }
}

/** CheckoutChain over Concordium gRPC. */
export function grpcCheckoutChain(client: ConcordiumGRPCNodeClient): CheckoutChain {
  return {
    async nextNonce(sender) {
      return (await client.getNextAccountNonce(AccountAddress.fromBase58(sender))).nonce;
    },
    async finalized(txHash, timeoutMs) {
      const hash = TransactionHash.fromHexString(txHash);
      const until = Date.now() + timeoutMs;
      for (;;) {
        let status: Awaited<ReturnType<typeof client.getBlockItemStatus>> | undefined;
        try { status = await client.getBlockItemStatus(hash); } catch { /* not seen by this node yet */ }
        if (status?.status === 'finalized') {
          const s = status.outcome?.summary;
          if (!s || s.type !== 'accountTransaction') return { ok: false, reason: 'not an account transaction' };
          if (s.transactionType === 'failed') return { ok: false, reason: 'the transfer was rejected on chain' };
          if (s.transactionType !== 'transferWithMemo') return { ok: false, reason: `expected a CCD transfer with memo, found ${s.transactionType}` };
          return {
            ok: true, txHash, sender: s.sender.address, to: s.transfer.to.address,
            amountMicroCcd: CcdAmount.toMicroCcd(s.transfer.amount).toString(),
            memo: decodeMemo(s.memo.memo), sponsor: s.sponsor?.sponsor.address,
          };
        }
        if (Date.now() > until) return { ok: false, reason: 'the transfer was not finalized in time' };
        await new Promise((r) => setTimeout(r, 2_000));
      }
    },
  };
}
