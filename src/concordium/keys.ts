import { readFileSync } from 'node:fs';
import {
  AccountAddress, buildAccountSigner, parseWallet, type AccountSigner,
} from '@concordium/web-sdk';

/** A Concordium account we can sign for, loaded from a wallet "Export private key" file. */
export interface CcdAccount {
  address: string;
  accountAddress: AccountAddress.Type;
  signer: AccountSigner;
  /** Raw ed25519 sign key (hex) of credential 0 / key 0 — needed by the x402 facilitator signer. */
  signKeyHex: string;
}

/**
 * Load an account from a Concordium Wallet export file (WalletExportFormat JSON).
 * The file is read in-process only; nothing from it is logged.
 */
export function loadAccountFromExport(path: string): CcdAccount {
  return loadAccountFromJson(readFileSync(path, 'utf8'), path);
}

/** Same, from the export file's contents (e.g. a base64 env var on a host without a key directory). */
export function loadAccountFromJson(json: string, label = 'env'): CcdAccount {
  const path = label;
  const wallet = parseWallet(json);
  const keys = wallet.value.accountKeys.keys as Record<string, { keys: Record<string, { signKey: string }> }>;
  const signKeyHex = keys['0']?.keys['0']?.signKey;
  if (!signKeyHex) throw new Error(`export file has no credential 0 / key 0: ${path}`);
  return {
    address: wallet.value.address,
    accountAddress: AccountAddress.fromBase58(wallet.value.address),
    signer: buildAccountSigner(wallet),
    signKeyHex,
  };
}
