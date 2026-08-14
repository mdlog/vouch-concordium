/**
 * Generates (once) a throwaway testnet3 signing key, saved to .testnet-key
 * (gitignored, 0600). Prints only the ADDRESS — fund that via the GOAT faucet.
 * The private key never leaves this file / this machine.
 */
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';

const KEY_PATH = new URL('../.testnet-key', import.meta.url).pathname;

let key: `0x${string}`;
if (existsSync(KEY_PATH)) {
  key = readFileSync(KEY_PATH, 'utf8').trim() as `0x${string}`;
  console.log('Reusing existing .testnet-key');
} else {
  key = generatePrivateKey();
  writeFileSync(KEY_PATH, key, { mode: 0o600 });
  chmodSync(KEY_PATH, 0o600);
  console.log('Generated a fresh throwaway testnet3 key → .testnet-key (0600, gitignored)');
}

const account = privateKeyToAccount(key);
console.log('');
console.log('  FUND THIS ADDRESS on GOAT testnet3 (chain 48816):');
console.log(`  ${account.address}`);
console.log('');
console.log('  Faucet: connect a wallet at the GOAT testnet3 faucet and send test BTC here,');
console.log('  or bridge to this address. A tiny amount (gas only) is enough.');
console.log('  Then run:  npm run onchain:testnet');
