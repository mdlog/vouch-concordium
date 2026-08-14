import { loadEnv } from '../env.js';
import { getNetwork } from '../config.js';
import { makeWalletClient } from '../chain/clients.js';
import { registerAgent, type WriteClient } from '../chain/erc8004.js';

// One-time: register Vouch as an ERC-8004 agent (Evaluator) on the configured network.
// Usage: npm run register -- https://vouch.example/agent.json
const agentURI = process.argv[2];
if (!agentURI) {
  console.error('usage: npm run register -- <agentURI>');
  process.exit(1);
}

const env = loadEnv();
const net = getNetwork(env.network);
const walletClient = makeWalletClient(net, env.privateKey);
const wallet: WriteClient = { writeContract: (a) => walletClient.writeContract(a as never) };

const tx = await registerAgent(wallet, net, agentURI);
console.log(`[vouch] register tx on ${env.network} (chain ${net.chainId}): ${tx}`);
console.log(`[vouch] view: ${'https://explorer.goat.network/tx/'}${tx}`);
