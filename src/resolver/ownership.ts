import { verifyMessage } from 'viem';
import type { ReadClient } from '../chain/erc8004.js';
import { getAgentWallet } from '../chain/erc8004.js';
import type { NetworkConfig } from '../config.js';

/**
 * Proves the requester controls the agent's communicationAddress (self-audit gate):
 * they must sign the challenge nonce with that address's key.
 */
export async function verifyOwnershipSignature(params: {
  address: `0x${string}`;
  nonce: string;
  signature: `0x${string}`;
}): Promise<boolean> {
  return verifyMessage({ address: params.address, message: params.nonce, signature: params.signature });
}

/**
 * Optional stronger check: the signed address is also the agent's on-chain wallet.
 * Returns true only if both the signature verifies AND the on-chain wallet matches.
 */
export async function verifySelfAudit(
  client: ReadClient,
  net: NetworkConfig,
  params: { agentId: string; address: `0x${string}`; nonce: string; signature: `0x${string}` },
): Promise<boolean> {
  const sigOk = await verifyOwnershipSignature(params);
  if (!sigOk) return false;
  const onChain = (await getAgentWallet(client, net, BigInt(params.agentId))).toLowerCase();
  return onChain === params.address.toLowerCase();
}
