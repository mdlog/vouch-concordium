import { createPublicClient, http, defineChain, parseAbi, encodeFunctionData } from 'viem';

const REP_ABI = parseAbi([
  'function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)',
  'function getSummary(uint256 agentId, address[] clientAddresses, string tag1, string tag2) view returns (uint64,int128,uint8)',
]);
const ID_ABI = parseAbi(['function getAgentWallet(uint256) view returns (address)']);

const NETS = [
  { name: 'testnet3', id: 48816, rpc: 'https://rpc.testnet3.goat.network',
    identity: '0x556089008Fc0a60cD09390Eca93477ca254A5522', reputation: '0xd9140951d8aE6E5F625a02F5908535e16e3af964' },
  { name: 'mainnet', id: 2345, rpc: 'https://rpc.goat.network',
    identity: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432', reputation: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63' },
] as const;

const RANDOM_CALLER = '0x1111111111111111111111111111111111111111';
const EIP1967_IMPL = '0x360894a13ba1a3210667c828492db98dca3e2076b7d6e01af4c7b5e2f1e4e4a0'; // keccak256('eip1967.proxy.implementation')-1

async function main() {
for (const net of NETS) {
  const chain = defineChain({ id: net.id, name: net.name, nativeCurrency: { name: 'BTC', symbol: 'BTC', decimals: 18 }, rpcUrls: { default: { http: [net.rpc] } } });
  const client = createPublicClient({ chain, transport: http(net.rpc) });
  console.log(`\n════════ ${net.name} (chain ${net.id}) ════════`);

  // 1) find an existing agentId
  let existing: bigint | null = null;
  for (let i = 1n; i <= 8n; i++) {
    try {
      const w = await client.readContract({ address: net.identity as `0x${string}`, abi: ID_ABI, functionName: 'getAgentWallet', args: [i] }) as string;
      const has = w && w !== '0x0000000000000000000000000000000000000000';
      console.log(`  agentId ${i}: wallet=${w}${has ? '  <- EXISTS' : ''}`);
      if (has && existing === null) existing = i;
    } catch (e) {
      console.log(`  agentId ${i}: getAgentWallet reverted (${(e as Error).message.split('\n')[0].slice(0, 60)})`);
    }
  }

  // 2) EIP-1967 implementation behind the reputation proxy
  try {
    const slot = await client.getStorageAt({ address: net.reputation as `0x${string}`, slot: EIP1967_IMPL as `0x${string}` });
    console.log(`  reputation impl slot: ${slot}`);
  } catch (e) { console.log(`  impl slot read failed: ${(e as Error).message.slice(0, 60)}`); }

  // 3) simulate giveFeedback from an unfunded random caller (no gas, no key) -> detect access control
  const targetId = existing ?? 1n;
  const args = [targetId, 50n, 0, 'security', 'vouch:probe', 'https://x', 'https://x/r', `0x${'00'.repeat(32)}`] as const;
  try {
    await client.call({
      account: RANDOM_CALLER as `0x${string}`,
      to: net.reputation as `0x${string}`,
      data: encodeFunctionData({ abi: REP_ABI, functionName: 'giveFeedback', args: args as never }),
    });
    console.log(`  giveFeedback(sim, caller=random, agentId=${targetId}): ✅ NO REVERT — permissionless for arbitrary caller`);
  } catch (e) {
    const msg = (e as Error).message.split('\n').filter((l) => l.trim()).slice(0, 4).join(' | ');
    console.log(`  giveFeedback(sim, caller=random, agentId=${targetId}): ⚠ revert -> ${msg.slice(0, 220)}`);
  }
}
}
main().catch((e) => { console.error(e); process.exit(1); });
