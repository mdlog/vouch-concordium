import { createHash } from 'node:crypto';
import {
  AccountAddress, signMessage, verifyMessageSignature, type AccountTransactionSignature,
} from '@concordium/web-sdk';
import type { SecurityVerdict } from '../types.js';
import { canonicalize, stripForHash } from '../attestation/signer.js';
import type { CcdAccount } from './keys.js';
import type { ConcordiumGRPCNodeClient } from '@concordium/web-sdk/nodejs';

/** SHA-256 over the canonical verdict content (attestation artefacts excluded). */
export function verdictSha256(v: SecurityVerdict): string {
  return createHash('sha256').update(canonicalize(stripForHash(v))).digest('hex');
}

export const signedMessageFor = (sha: string) => `vouch-verdict:${sha}`;

/** Sign the verdict hash with Vouch's Concordium account key (verifiable against on-chain credentials). */
export async function signVerdictCcd(account: CcdAccount, v: SecurityVerdict): Promise<Pick<SecurityVerdict, 'sha256' | 'signer' | 'ccdSignature' | 'feedbackHash'>> {
  const sha = verdictSha256(v);
  const sig = await signMessage(account.accountAddress, signedMessageFor(sha), account.signer);
  return { sha256: sha, signer: account.address, ccdSignature: JSON.stringify(sig), feedbackHash: `0x${sha}` };
}

/** Anyone can check a verdict: recompute the hash, then verify the signature against the signer's on-chain keys. */
export async function verifyVerdictCcd(client: ConcordiumGRPCNodeClient, v: SecurityVerdict): Promise<boolean> {
  if (!v.ccdSignature || !v.signer || !v.sha256) return false;
  if (verdictSha256(v) !== v.sha256) return false;
  const info = await client.getAccountInfo(AccountAddress.fromBase58(v.signer));
  return verifyMessageSignature(signedMessageFor(v.sha256), JSON.parse(v.ccdSignature) as AccountTransactionSignature, info);
}
