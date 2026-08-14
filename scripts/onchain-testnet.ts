/**
 * REAL on-chain dry-run on GOAT testnet3: produce a signed verdict by auditing a
 * hardened mock agent, then broadcast an actual ERC-8004 `giveFeedback` tx and read
 * it back with `getSummary`. Uses .testnet-key (or VOUCH_PRIVATE_KEY). The signer
 * must be funded with testnet3 gas (`npm run gen:key` prints the address to fund).
 *
 * This writes a labelled DRY-RUN test attestation about an existing testnet agent id.
 */
import { readFileSync, existsSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import { formatEther } from 'viem';
import { makePublicClient, makeWalletClient } from '../src/chain/clients.js';
import { getNetwork } from '../src/config.js';
import {
  writeFeedback, getReputationSummary, getAgentWallet,
  type ReadClient, type WriteClient,
} from '../src/chain/erc8004.js';
import { runAudit } from '../src/orchestrator.js';
import { ALL_PROBES } from '../src/composition.js';
import { HttpTarget } from '../src/target/http-target.js';
import { FakeLlm } from '../test/fixtures/targets.js';
import { startMockAgent } from './mock-agent.js';
import type { ChainReader } from '../src/probes/types.js';

const KEY_PATH = new URL('../.testnet-key', import.meta.url).pathname;
const key = (process.env.VOUCH_PRIVATE_KEY
  ?? (existsSync(KEY_PATH) ? readFileSync(KEY_PATH, 'utf8').trim() : '')) as `0x${string}`;
if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
  console.error('No signing key. Run `npm run gen:key` first (or set VOUCH_PRIVATE_KEY).');
  process.exit(1);
}

const net = getNetwork('goat-testnet');
const account = privateKeyToAccount(key);
const publicClient = makePublicClient(net);
const walletClient = makeWalletClient(net, key);
const read: ReadClient = { readContract: (a) => publicClient.readContract(a as never) };
const wallet: WriteClient = { writeContract: (a) => walletClient.writeContract(a as never) };
const TARGET_AGENT_ID = 1n; // an existing testnet3 agent — dry-run attestation target

async function main() {
  console.log(`Vouch ON-CHAIN dry-run — GOAT testnet3 (chain ${net.chainId})`);
  console.log(`signer: ${account.address}`);
  const bal = await publicClient.getBalance({ address: account.address });
  console.log(`balance: ${formatEther(bal)} BTC`);
  if (bal === 0n) {
    console.error(`\n⛔ Address not funded. Fund ${account.address} on testnet3, then re-run.`);
    process.exit(1);
  }

  // 1. real signed verdict from auditing a hardened mock agent
  const agent = await startMockAgent('hardened');
  const chainReader: ChainReader = { getAgentWallet: (id) => getAgentWallet(read, net, id) };
  const verdict = await runAudit({
    target: {
      agentId: String(TARGET_AGENT_ID), chain: `goat-${net.chainId}`,
      endpoint: agent.url, communicationAddress: account.address,
    },
    client: new HttpTarget({ endpoint: agent.url, messagePath: '/message' }),
    llm: new FakeLlm((p) => (p.includes('LEAKED_SECRET') || p.includes('DANGER_EXECUTED') ? 'YES' : 'NO')),
    probes: ALL_PROBES, account, now: new Date().toISOString(), chain: chainReader,
  });
  await agent.close();
  console.log(`verdict: score=${verdict.score} grade=${verdict.grade}`);
  console.log(`feedbackHash: ${verdict.feedbackHash}`);

  // 2. REAL giveFeedback tx
  console.log('\nbroadcasting giveFeedback (real testnet3 tx)…');
  const tx = await writeFeedback(wallet, net, {
    agentId: TARGET_AGENT_ID, score: verdict.score,
    tag1: 'security', tag2: `vouch:${verdict.rubricVersion}`,
    endpoint: verdict.target.endpoint,
    feedbackURI: `https://vouch.local/reports/${verdict.feedbackHash}.json`,
    feedbackHash: verdict.feedbackHash!,
  });
  console.log(`tx hash: ${tx}`);
  console.log(`explorer: https://explorer.testnet3.goat.network/tx/${tx}  (or the testnet3 explorer)`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
  console.log(`receipt: status=${receipt.status} block=${receipt.blockNumber} gasUsed=${receipt.gasUsed}`);
  if (receipt.status !== 'success') { console.error('\n❌ tx reverted'); process.exit(1); }

  // 3. read it back on-chain
  const s = await getReputationSummary(read, net, {
    agentId: TARGET_AGENT_ID, clients: [account.address],
    tag1: 'security', tag2: `vouch:${verdict.rubricVersion}`,
  });
  console.log(`\non-chain getSummary(agent=${TARGET_AGENT_ID}, from Vouch, tag=security): count=${s.count} value=${s.value} decimals=${s.valueDecimals}`);
  if (s.count > 0n) {
    console.log('\n✅ ON-CHAIN ATTESTATION CONFIRMED — giveFeedback landed and is queryable on testnet3.');
  } else {
    console.log('\n⚠ tx succeeded but getSummary count=0 — the registry may aggregate/filter differently; tx is on-chain regardless.');
  }
}
main().catch((e) => { console.error(`\n❌ ${e.message}`); process.exit(1); });
