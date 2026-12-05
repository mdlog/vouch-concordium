import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Public, committed deployment state: which CIS-8004 tokens are Vouch and the demo agents. */
export interface AgentState {
  slug: string;              // 'vouch' | 'shopbot-naive' | 'shopbot-defended'
  tokenId: string;
  badge: string;             // CIS-2 token address
  owner: string;
  cardUrl: string;
  sha256: string;
  registerTx?: string;
  setUriTx?: string;
  setWalletTx?: string;
}
export interface DeployState {
  network: string;
  publicBaseUrl: string;
  agents: Record<string, AgentState>;
  cis8?: { externalKey: string; registerTx: string; externalReferenceTx?: string; evmAddress: string };
}

export const DATA_DIR = process.env.VOUCH_DATA_DIR ?? 'data';
export const statePath = () => join(DATA_DIR, 'state.json');
export const cardPath = (slug: string) => join(DATA_DIR, 'cards', `${slug}.json`);

export function loadState(): DeployState | undefined {
  return existsSync(statePath()) ? (JSON.parse(readFileSync(statePath(), 'utf8')) as DeployState) : undefined;
}
export function saveState(s: DeployState): void {
  mkdirSync(dirname(statePath()), { recursive: true });
  writeFileSync(statePath(), JSON.stringify(s, null, 2) + '\n');
}
export function readCard(slug: string): Buffer | undefined {
  return existsSync(cardPath(slug)) ? readFileSync(cardPath(slug)) : undefined;
}
export function writeCard(slug: string, bytes: Buffer): void {
  mkdirSync(dirname(cardPath(slug)), { recursive: true });
  writeFileSync(cardPath(slug), bytes);
}
