/**
 * Concordium Wallet for Web, for the "Audit your own agent" checkout. Loaded on demand by the page:
 *   const w = await import('/js/wallet.js');
 * Built with `npm run build:web` (esbuild → public/js/wallet.js).
 */
import { Transaction } from '@concordium/web-sdk/transactions';

/** The slice of the wallet's injected API (window.concordium) this page uses. */
interface WalletApi {
  connect(): Promise<string | undefined>;
  getMostRecentlySelectedAccount(): Promise<string | undefined>;
  getSelectedChain?(): Promise<string | undefined>;
  sendSponsoredTransaction(accountAddress: string, transaction: Transaction.Signable): Promise<string>;
  on(event: 'accountChanged' | 'accountDisconnected' | 'chainChanged', cb: (v: string) => void): void;
}

declare global { interface Window { concordium?: WalletApi } }

/** Genesis block hash of Concordium testnet: what getSelectedChain() returns when the wallet is on testnet. */
export const TESTNET_GENESIS = '4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796';

/** Wait briefly for the extension to inject its API (same contract as detectConcordiumProvider). */
export function detect(timeoutMs = 2500): Promise<WalletApi | undefined> {
  if (window.concordium) return Promise.resolve(window.concordium);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(window.concordium), timeoutMs);
    window.addEventListener('concordium#initialized', () => { clearTimeout(t); resolve(window.concordium); }, { once: true });
  });
}

export async function connect(): Promise<{ account: string; testnet: boolean | undefined }> {
  const w = await detect();
  if (!w) throw new Error('Concordium Wallet for Web was not found in this browser');
  const account = (await w.connect()) ?? (await w.getMostRecentlySelectedAccount());
  if (!account) throw new Error('the wallet did not share an account');
  let testnet: boolean | undefined;
  try { const g = await w.getSelectedChain?.(); testnet = g ? g === TESTNET_GENESIS : undefined; } catch { /* older wallets */ }
  return { account, testnet };
}

export async function onChange(cb: (account: string | undefined) => void): Promise<void> {
  const w = await detect();
  if (!w) return;
  w.on('accountChanged', (a) => cb(a));
  w.on('accountDisconnected', () => cb(undefined));
}

/**
 * Hand Vouch's sponsor-signed transfer to the wallet: the owner reviews it, signs as sender, and the wallet
 * submits it. Resolves to the transaction hash. The account is passed as a Base58 string.
 */
export async function pay(account: string, sponsoredTransaction: unknown): Promise<string> {
  const w = await detect();
  if (!w) throw new Error('Concordium Wallet for Web was not found in this browser');
  const tx = Transaction.signableFromJSON(sponsoredTransaction);
  return w.sendSponsoredTransaction(account, tx);
}
