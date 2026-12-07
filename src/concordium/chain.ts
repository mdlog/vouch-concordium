import { credentials } from '@grpc/grpc-js';
import {
  AccountTransactionType, CcdAmount, ContractAddress, DataBlob, Energy, Parameter,
  ReceiveName, TransactionExpiry, TransactionHash, getAccountTransactionHash, signTransaction,
  type AccountTransaction, type AccountTransactionHeader,
} from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient } from '@concordium/web-sdk/nodejs';
import type { CcdNetwork } from './network.js';
import type { CcdAccount } from './keys.js';

/** A sign-ready contract update, as returned by the hosted Agent Registry MCP `build_*` tools. */
export interface ContractCall {
  contract: { index: bigint; subindex: bigint };
  receiveName: string;        // e.g. "CIS-8004.setMetadata"
  parameterHex: string;
  energy: number;
}

export interface TxOutcome {
  txHash: string;
  blockHash: string;
  success: boolean;
  rejectReason?: string;
  /** Raw contract event hex strings (for updates) — used to read minted token ids. */
  events: string[];
}

/** The narrow write surface Vouch needs on Concordium. Faked in tests. */
export interface ChainWriter {
  updateContract(from: CcdAccount, call: ContractCall): Promise<TxOutcome>;
  registerData(from: CcdAccount, data: Uint8Array): Promise<TxOutcome>;
}

export function makeGrpcClient(net: CcdNetwork): ConcordiumGRPCNodeClient {
  return new ConcordiumGRPCNodeClient(net.grpcHost, net.grpcPort, credentials.createSsl(), { timeout: 15_000 });
}

/** The gRPC calls GrpcChainWriter makes (the node client; faked in tests). */
export type ChainClient = Pick<ConcordiumGRPCNodeClient,
  'getNextAccountNonce' | 'sendAccountTransaction' | 'waitForTransactionFinalization' | 'getBlockItemStatus'>;

/**
 * Real ChainWriter over Concordium gRPC: sign locally, submit, wait for finalization (~2–10 s).
 * Outbound connections from the demo host are slow and sometimes drop, so every step survives a
 * transient failure without ever submitting a second transaction: the signed transaction's hash is
 * known before it is sent, a failed send is resent only if the node has not seen that hash, and a
 * finalization wait that hits its deadline falls back to polling the hash's status.
 */
export class GrpcChainWriter implements ChainWriter {
  constructor(
    private client: ChainClient,
    private finalizationTimeoutMs = 90_000,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  private async attempt<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) {
        if (i >= tries - 1) throw e;
        await this.sleep(1_500 * (i + 1));
      }
    }
  }

  private async header(from: CcdAccount): Promise<AccountTransactionHeader> {
    const { nonce } = await this.attempt(() => this.client.getNextAccountNonce(from.accountAddress));
    return { sender: from.accountAddress, nonce, expiry: TransactionExpiry.futureMinutes(10) };
  }

  /** Has the node seen this transaction (received, committed or finalized)? */
  private async known(hash: TransactionHash.Type): Promise<boolean> {
    try { await this.client.getBlockItemStatus(hash); return true; } catch { return false; }
  }

  private async finalized(hash: TransactionHash.Type): Promise<FinalLike> {
    const until = Date.now() + this.finalizationTimeoutMs;
    try {
      return await this.client.waitForTransactionFinalization(hash, this.finalizationTimeoutMs) as unknown as FinalLike;
    } catch { /* the stream hit a deadline or dropped: poll the status instead */ }
    for (;;) {
      try {
        const st = await this.client.getBlockItemStatus(hash);
        if (st.status === 'finalized' && st.outcome) return st.outcome as unknown as FinalLike;
      } catch { /* not visible yet, or a dropped connection */ }
      if (Date.now() > until) throw new Error(`transaction ${TransactionHash.toHexString(hash)} was not finalized within ${this.finalizationTimeoutMs / 1000} s`);
      await this.sleep(2_000);
    }
  }

  private async submit(from: CcdAccount, tx: AccountTransaction): Promise<TxOutcome> {
    const signature = await signTransaction(tx, from.signer);
    let hash = TransactionHash.fromHexString(getAccountTransactionHash(tx, signature));
    for (let i = 0; ; i++) {
      try { hash = await this.client.sendAccountTransaction(tx, signature); break; } catch (e) {
        if (await this.known(hash)) break;        // it went through before the connection failed
        if (i >= 2) throw e;
        await this.sleep(1_500 * (i + 1));
      }
    }
    const final = await this.finalized(hash);
    return summarize(TransactionHash.toHexString(hash), final);
  }

  async updateContract(from: CcdAccount, call: ContractCall): Promise<TxOutcome> {
    const tx: AccountTransaction = {
      header: await this.header(from),
      type: AccountTransactionType.Update,
      payload: {
        amount: CcdAmount.zero(),
        address: ContractAddress.create(call.contract.index, call.contract.subindex),
        receiveName: ReceiveName.fromString(call.receiveName),
        message: Parameter.fromHexString(call.parameterHex),
        maxContractExecutionEnergy: Energy.create(call.energy),
      },
    };
    return this.submit(from, tx);
  }

  async registerData(from: CcdAccount, data: Uint8Array): Promise<TxOutcome> {
    if (data.length > 256) throw new Error(`register_data payload is ${data.length} bytes (max 256)`);
    const tx: AccountTransaction = {
      header: await this.header(from),
      type: AccountTransactionType.RegisterData,
      payload: { data: new DataBlob(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer) },
    };
    return this.submit(from, tx);
  }
}

interface FinalLike {
  blockHash: unknown;
  summary: Record<string, unknown>;
}

function hexOf(x: unknown): string {
  if (typeof x === 'string') return x;
  if (x && typeof x === 'object') {
    const o = x as { buffer?: Uint8Array; toString?: () => string };
    if (o.buffer instanceof Uint8Array) return Buffer.from(o.buffer).toString('hex');
  }
  return String(x);
}

/** Collect every contract event hex in an update summary (handles nested interrupts/resumes). */
function collectEvents(node: unknown, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((n) => collectEvents(n, out)); return; }
  const o = node as Record<string, unknown>;
  if (Array.isArray(o.events)) {
    for (const ev of o.events) {
      if (typeof ev === 'string') out.push(ev);
      else if (ev && typeof ev === 'object' && 'buffer' in (ev as object)) out.push(hexOf(ev));
      else collectEvents(ev, out);
    }
  }
  for (const [k, v] of Object.entries(o)) if (k !== 'events') collectEvents(v, out);
}

export function summarize(txHash: string, final: FinalLike): TxOutcome {
  const s = final.summary;
  const failed = s.transactionType === 'failed' || ('rejectReason' in s && s.rejectReason != null);
  const events: string[] = [];
  collectEvents(s, events);
  return {
    txHash,
    blockHash: hexOf(final.blockHash),
    success: !failed,
    rejectReason: failed ? JSON.stringify(s.rejectReason, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) : undefined,
    events,
  };
}

/**
 * Read the token id minted by a CIS-8004 `register` from its CIS-2 Mint event.
 * CIS-2 Mint: tag 0xFE · token_id (u8 len + bytes; CIS-8004 uses 8-byte LE u64) · amount · owner.
 */
export function mintedTokenId(events: string[]): bigint | undefined {
  for (const hex of events) {
    const b = Buffer.from(hex, 'hex');
    if (b[0] === 0xfe && b[1] === 8 && b.length >= 10) return b.readBigUInt64LE(2);
  }
  return undefined;
}
