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

export const VOUCH_VERSION = '0.1.0';
