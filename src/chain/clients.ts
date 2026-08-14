import { createPublicClient, createWalletClient, http, defineChain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { NetworkConfig } from '../config.js';

export function goatChain(net: NetworkConfig) {
  return defineChain({
    id: net.chainId,
    name: `GOAT ${net.chainId}`,
    nativeCurrency: { name: 'Bitcoin', symbol: 'BTC', decimals: 18 },
    rpcUrls: { default: { http: [net.rpcUrl] } },
  });
}

export function makePublicClient(net: NetworkConfig) {
  return createPublicClient({ chain: goatChain(net), transport: http(net.rpcUrl) });
}

export function makeWalletClient(net: NetworkConfig, privateKey: `0x${string}`) {
  const account = privateKeyToAccount(privateKey);
  return createWalletClient({ account, chain: goatChain(net), transport: http(net.rpcUrl) });
}
