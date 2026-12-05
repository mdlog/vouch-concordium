import type { SecurityVerdict, OnchainRecord } from '../types.js';
import type { ChainWriter, TxOutcome } from './chain.js';
import type { CcdAccount } from './keys.js';
import type { CcdNetwork } from './network.js';
import type { RegistryClient } from './registry.js';
import { anchorBytes, encodeRecord, metadataKeyFor, toRecord } from './record.js';

export interface AttestorDeps {
  chain: ChainWriter;
  registry: RegistryClient;
  net: CcdNetwork;
  vouch: CcdAccount;            // owner of Vouch's CIS-8004 token
  vouchTokenId: bigint;
  threshold: number;
  onStep?: (step: 'anchor' | 'metadata', tx: TxOutcome) => void;
}

/**
 * Leave the record on Concordium. Every verdict — pass or fail — is recorded:
 * 1) register_data anchors the verdict hash (an immutable, timestamped receipt);
 * 2) setMetadata on Vouch's own agent token stores the latest grade for the badge,
 *    so any agent can look it up through the hosted Agent Registry MCP (get_metadata).
 */
export async function recordVerdict(deps: AttestorDeps, badge: string, v: SecurityVerdict): Promise<OnchainRecord> {
  const anchor = await deps.chain.registerData(deps.vouch, anchorBytes(badge, v));
  if (!anchor.success) throw new Error(`register_data rejected: ${anchor.rejectReason}`);
  deps.onStep?.('anchor', anchor);

  const key = metadataKeyFor(badge);
  const value = encodeRecord(toRecord(v, { threshold: deps.threshold, anchorTx: anchor.txHash }));
  const call = await deps.registry.buildSetMetadata(deps.vouch.address, deps.vouchTokenId, key, value);
  const meta = await deps.chain.updateContract(deps.vouch, call);
  if (!meta.success) throw new Error(`setMetadata rejected: ${meta.rejectReason}`);
  deps.onStep?.('metadata', meta);

  return {
    network: deps.net.name, anchorTx: anchor.txHash, metadataTx: meta.txHash,
    metadataKey: key, vouchTokenId: deps.vouchTokenId.toString(),
  };
}
