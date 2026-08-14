/**
 * Registers Vouch as an ERC-8004 agent on GOAT testnet3 (calls IdentityRegistry.register).
 * Uses .testnet-key (or VOUCH_PRIVATE_KEY); the signer must be funded with gas.
 * Extracts the assigned agentId from the mint (ERC-721 Transfer from 0x0) and verifies it.
 *
 * agentURI defaults to a testnet placeholder — set VOUCH_AGENT_URI to your hosted agent.json at go-live.
 */
import { readFileSync, existsSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import { formatEther } from 'viem';
import { makePublicClient, makeWalletClient } from '../src/chain/clients.js';
import { getNetwork } from '../src/config.js';
import { registerAgent, getAgentWallet, type ReadClient, type WriteClient } from '../src/chain/erc8004.js';

const KEY_PATH = new URL('../.testnet-key', import.meta.url).pathname;
const key = (process.env.VOUCH_PRIVATE_KEY
  ?? (existsSync(KEY_PATH) ? readFileSync(KEY_PATH, 'utf8').trim() : '')) as `0x${string}`;
if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
  console.error('No signing key. Run `npm run gen:key` first (or set VOUCH_PRIVATE_KEY).');
  process.exit(1);
}

const AGENT_URI = process.env.VOUCH_AGENT_URI ?? 'https://vouch.local/agent.json'; // testnet placeholder
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const net = getNetwork('goat-testnet');
const account = privateKeyToAccount(key);
const publicClient = makePublicClient(net);
const walletClient = makeWalletClient(net, key);
const read: ReadClient = { readContract: (a) => publicClient.readContract(a as never) };
const wallet: WriteClient = { writeContract: (a) => walletClient.writeContract(a as never) };

async function main() {
  console.log(`Register Vouch as ERC-8004 agent — GOAT testnet3 (chain ${net.chainId})`);
  console.log(`signer:   ${account.address}`);
  console.log(`agentURI: ${AGENT_URI}`);
  const bal = await publicClient.getBalance({ address: account.address });
  console.log(`balance:  ${formatEther(bal)} BTC`);
  if (bal === 0n) { console.error('⛔ signer not funded'); process.exit(1); }

  console.log('\nbroadcasting register()…');
  const tx = await registerAgent(wallet, net, AGENT_URI);
  console.log(`tx hash:  ${tx}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
  console.log(`receipt:  status=${receipt.status} block=${receipt.blockNumber} gasUsed=${receipt.gasUsed}`);
  if (receipt.status !== 'success') { console.error('❌ tx reverted'); process.exit(1); }

  let agentId: bigint | null = null;
  for (const log of receipt.logs) {
    if (log.topics[0]?.toLowerCase() === TRANSFER_TOPIC && log.topics.length >= 4) {
      const from = BigInt(`0x${log.topics[1]!.slice(26)}`);
      if (from === 0n) { agentId = BigInt(log.topics[3]!); break; }
    }
  }
  if (agentId === null) {
    console.log('\n✅ register() succeeded (agentId not auto-parsed — check the explorer logs).');
    return;
  }
  const w = await getAgentWallet(read, net, agentId);
  const ok = w.toLowerCase() === account.address.toLowerCase();
  console.log(`\n✅ Vouch registered — agentId = ${agentId}`);
  console.log(`getAgentWallet(${agentId}) = ${w}  ${ok ? '✓ matches Vouch signer' : '✗ mismatch'}`);
  console.log(`explorer: https://explorer.testnet3.goat.network/tx/${tx}`);
}
main().catch((e) => { console.error(`\n❌ ${e.message}`); process.exit(1); });
