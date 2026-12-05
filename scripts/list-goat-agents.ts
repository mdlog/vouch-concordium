/**
 * Read-only: enumerate ERC-8004 agents on GOAT and check whether any expose a
 * live, reachable endpoint (from their agent card). No probing — just discovery.
 */
import { createPublicClient, http, defineChain, parseAbi } from 'viem';

const URI_ABI = parseAbi([
  'function tokenURI(uint256) view returns (string)',
  'function agentURI(uint256) view returns (string)',
  'function getAgentURI(uint256) view returns (string)',
]);

const NETS = [
  { name: 'testnet3', id: 48816, rpc: 'https://rpc.testnet3.goat.network', reg: '0x556089008Fc0a60cD09390Eca93477ca254A5522' },
  { name: 'mainnet',  id: 2345,  rpc: 'https://rpc.goat.network',          reg: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432' },
] as const;

async function readUri(client: any, reg: string, id: bigint): Promise<string | null> {
  for (const fn of ['tokenURI', 'agentURI', 'getAgentURI'] as const) {
    try {
      const u = await client.readContract({ address: reg, abi: URI_ABI, functionName: fn, args: [id] });
      if (u) return String(u);
    } catch { /* try next */ }
  }
  return null;
}

async function main() {
  for (const net of NETS) {
    const chain = defineChain({ id: net.id, name: net.name, nativeCurrency: { name: 'BTC', symbol: 'BTC', decimals: 18 }, rpcUrls: { default: { http: [net.rpc] } } });
    const client = createPublicClient({ chain, transport: http(net.rpc) });
    console.log(`\n════ ${net.name} (chain ${net.id}) ════`);
    for (let id = 1n; id <= 8n; id++) {
      const uri = await readUri(client, net.reg, id);
      if (!uri) { console.log(`  #${id}: (no URI getter / empty)`); continue; }
      let endpoint = '(none in card)';
      let live = '';
      if (/^https?:\/\//.test(uri)) {
        try {
          const r = await fetch(uri, { signal: AbortSignal.timeout(8000) });
          const card = await r.json().catch(() => ({}));
          endpoint = card?.services?.[0]?.endpoint ?? card?.endpoint ?? '(no endpoint field)';
          if (/^https:\/\//.test(endpoint)) {
            const hr = await fetch(endpoint, { signal: AbortSignal.timeout(6000) }).catch(() => null);
            live = hr ? `LIVE(${hr.status})` : 'unreachable';
          }
        } catch (e) { endpoint = `card fetch failed: ${(e as Error).message.slice(0, 40)}`; }
      }
      console.log(`  #${id}: uri=${uri.slice(0, 48)} · endpoint=${String(endpoint).slice(0, 48)} ${live}`);
    }
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
