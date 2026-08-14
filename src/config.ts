export interface NetworkConfig {
  chainId: number;
  rpcUrl: string;
  identityRegistry: `0x${string}`;
  reputationRegistry: `0x${string}`;
}

export const NETWORKS = {
  'goat-mainnet': {
    chainId: 2345,
    rpcUrl: 'https://rpc.goat.network',
    identityRegistry: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
    reputationRegistry: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
  },
  'goat-testnet': {
    chainId: 48816,
    rpcUrl: 'https://rpc.testnet3.goat.network',
    identityRegistry: '0x556089008Fc0a60cD09390Eca93477ca254A5522',
    reputationRegistry: '0xd9140951d8aE6E5F625a02F5908535e16e3af964',
  },
} as const satisfies Record<string, NetworkConfig>;

export type NetworkName = keyof typeof NETWORKS;

export function getNetwork(name: NetworkName): NetworkConfig {
  const n = NETWORKS[name];
  if (!n) throw new Error(`Unknown network: ${name}`);
  return n;
}

// Default x402 payment token per network (verified on-chain 2026-08-14).
export const PAYMENT_TOKENS: Record<NetworkName, { symbol: string; contract: `0x${string}`; decimals: number }> = {
  'goat-mainnet': { symbol: 'USDC', contract: '0x3022b87ac063DE95b1570F46f5e470F8B53112D8', decimals: 6 },
  'goat-testnet': { symbol: 'USDT', contract: '0x030B2C744Fa080D97c0033214dEF6384f763aB21', decimals: 18 },
};

export const VOUCH_VERSION = '0.1.0';
