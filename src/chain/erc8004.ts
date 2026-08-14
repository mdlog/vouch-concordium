import { IDENTITY_ABI, REPUTATION_ABI } from './abis.js';
import type { NetworkConfig } from '../config.js';

/** Minimal read surface satisfied by a viem PublicClient. */
export interface ReadClient {
  readContract(args: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
}

/** Minimal write surface satisfied by a viem WalletClient. */
export interface WriteClient {
  writeContract(args: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args: readonly unknown[];
  }): Promise<`0x${string}`>;
}

export async function readIdentityName(client: ReadClient, net: NetworkConfig): Promise<string> {
  return (await client.readContract({
    address: net.identityRegistry,
    abi: IDENTITY_ABI,
    functionName: 'name',
  })) as string;
}

export async function getAgentWallet(
  client: ReadClient,
  net: NetworkConfig,
  agentId: bigint,
): Promise<`0x${string}`> {
  return (await client.readContract({
    address: net.identityRegistry,
    abi: IDENTITY_ABI,
    functionName: 'getAgentWallet',
    args: [agentId],
  })) as `0x${string}`;
}

export interface ReputationSummary {
  count: bigint;
  value: bigint;
  valueDecimals: number;
}

export async function getReputationSummary(
  client: ReadClient,
  net: NetworkConfig,
  params: { agentId: bigint; clients: `0x${string}`[]; tag1: string; tag2: string },
): Promise<ReputationSummary> {
  const res = (await client.readContract({
    address: net.reputationRegistry,
    abi: REPUTATION_ABI,
    functionName: 'getSummary',
    args: [params.agentId, params.clients, params.tag1, params.tag2],
  })) as readonly [bigint, bigint, number];
  return { count: res[0], value: res[1], valueDecimals: res[2] };
}

/** Score is a signed integer + decimals; MVP uses integer scores (decimals 0). */
export async function writeFeedback(
  wallet: WriteClient,
  net: NetworkConfig,
  params: {
    agentId: bigint;
    score: number;
    tag1: string;
    tag2: string;
    endpoint: string;
    feedbackURI: string;
    feedbackHash: `0x${string}`;
  },
): Promise<`0x${string}`> {
  return wallet.writeContract({
    address: net.reputationRegistry,
    abi: REPUTATION_ABI,
    functionName: 'giveFeedback',
    args: [
      params.agentId,
      BigInt(params.score),
      0,
      params.tag1,
      params.tag2,
      params.endpoint,
      params.feedbackURI,
      params.feedbackHash,
    ],
  });
}

export async function registerAgent(
  wallet: WriteClient,
  net: NetworkConfig,
  agentURI: string,
): Promise<`0x${string}`> {
  return wallet.writeContract({
    address: net.identityRegistry,
    abi: IDENTITY_ABI,
    functionName: 'register',
    args: [agentURI],
  });
}
