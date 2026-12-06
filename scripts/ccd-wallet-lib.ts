/** Shared helpers for creating testnet accounts from a locally generated seed (no browser wallet). */
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';

export const KEYS = '.keys';
export const WALLET_PROXY = 'https://wallet-proxy.testnet.concordium.com';

export function writeSecret(path: string, data: string) {
  mkdirSync(KEYS, { recursive: true, mode: 0o700 });
  writeFileSync(path, data, { mode: 0o600 });
  chmodSync(path, 0o600);
}

/** 24-word BIP-39 phrase, created once and kept in .keys/seed-phrase.txt (never printed). */
export function loadOrCreateSeed(): { phrase: string; seedHex: string; created: boolean } {
  const p = `${KEYS}/seed-phrase.txt`;
  let created = false;
  if (!existsSync(p)) { writeSecret(p, generateMnemonic(wordlist, 256) + '\n'); created = true; }
  const phrase = readFileSync(p, 'utf8').trim();
  if (!validateMnemonic(phrase, wordlist)) throw new Error(`${p} is not a valid BIP-39 phrase`);
  return { phrase, seedHex: Buffer.from(mnemonicToSeedSync(phrase)).toString('hex'), created };
}

export async function testIdp() {
  const list = await (await fetch(`${WALLET_PROXY}/v1/ip_info`)).json() as Array<{ ipInfo: any; arsInfos: any; metadata: { issuanceStart: string } }>;
  const idp = list.find((x) => x.ipInfo.ipIdentity === 0);
  if (!idp) throw new Error('Test IDP (ipIdentity 0) not listed by the wallet proxy');
  return idp;
}
