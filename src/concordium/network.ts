/**
 * Concordium network constants. Testnet values verified against the live
 * hosted Agent Registry MCP (`contract_info {network:"testnet"}`) on 2026-12-05.
 */
export interface CcdNetwork {
  name: 'testnet' | 'mainnet';
  caip2: string;
  grpcHost: string;
  grpcPort: number;
  registry: { index: bigint; subindex: bigint };   // CIS-8004 Agent Registry
  cis8: { index: bigint; subindex: bigint };       // CIS-8 External Key Registry
  explorer: string;                                // CCDExplorer base
  mcpUrl: string;                                  // hosted Agent Registry MCP (JSON-RPC)
  restUrl: string;                                 // REST twins of the MCP tools
}

export const TESTNET: CcdNetwork = {
  name: 'testnet',
  caip2: 'ccd:4221332d34e1694168c2a0c0b3fd0f27',
  grpcHost: 'grpc.testnet.concordium.com',
  grpcPort: 20000,
  registry: { index: 12802n, subindex: 0n },
  cis8: { index: 12801n, subindex: 0n },
  explorer: 'https://ccdexplorer.io/testnet',
  mcpUrl: 'https://agent-registry-mcp.concordium.com/mcp',
  restUrl: 'https://agent-registry-mcp.concordium.com/v1',
};

export const MAINNET: CcdNetwork = {
  name: 'mainnet',
  caip2: 'ccd:9dd9ca4d19e9393877d2c44b70f89acb',
  grpcHost: 'grpc.mainnet.concordium.software',
  grpcPort: 20000,
  registry: { index: 10082n, subindex: 0n },
  cis8: { index: 10081n, subindex: 0n },
  explorer: 'https://ccdexplorer.io/mainnet',
  mcpUrl: 'https://agent-registry-mcp.concordium.com/mcp',
  restUrl: 'https://agent-registry-mcp.concordium.com/v1',
};

export function getCcdNetwork(name: string): CcdNetwork {
  if (name === 'testnet') return TESTNET;
  if (name === 'mainnet') return MAINNET;
  throw new Error(`unknown Concordium network: ${name}`);
}

export const txUrl = (net: CcdNetwork, hash: string) => `${net.explorer}/transaction/${hash}`;
export const accountUrl = (net: CcdNetwork, addr: string) => `${net.explorer}/account/${addr}`;
export const BADGE_EXTENSION_URI = 'https://docs.concordium.com/a2a-extensions/concordium-badge/v1';
