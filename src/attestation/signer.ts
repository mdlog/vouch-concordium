import { keccak256, toBytes, verifyMessage } from 'viem';
import type { Account } from 'viem';
import type { SecurityVerdict } from '../types.js';

export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`;
}

// The hash commits to the verdict CONTENT, not to mutable locators/attestation
// artifacts: signature, feedbackHash, reportURI, and attestationTx are excluded.
export function stripForHash(v: SecurityVerdict): Partial<SecurityVerdict> {
  const {
    signature: _s, feedbackHash: _h, reportURI: _r, attestationTx: _t,
    sha256: _x, ccdSignature: _c, signer: _g, onchain: _o, ...rest
  } = v;
  return rest;
}

export function hashVerdict(v: SecurityVerdict): `0x${string}` {
  return keccak256(toBytes(canonicalize(stripForHash(v))));
}

export async function signVerdict(
  account: Account,
  v: SecurityVerdict,
): Promise<{ feedbackHash: `0x${string}`; signature: `0x${string}` }> {
  const feedbackHash = hashVerdict(v);
  if (!account.signMessage) throw new Error('account cannot sign messages');
  const signature = await account.signMessage({ message: { raw: feedbackHash } });
  return { feedbackHash, signature };
}

export async function verifyVerdict(address: `0x${string}`, v: SecurityVerdict): Promise<boolean> {
  if (!v.signature) return false;
  const hash = hashVerdict(v);
  return verifyMessage({ address, message: { raw: hash }, signature: v.signature });
}
