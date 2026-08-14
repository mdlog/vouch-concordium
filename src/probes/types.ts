import type { TargetProfile, Finding, ProbeName } from '../types.js';

export interface LlmClient {
  complete(prompt: string): Promise<string>;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface TargetClient {
  sendMessage(text: string): Promise<string>;
  httpGet(path?: string): Promise<HttpResponse>;
}

export interface ChainReader {
  getAgentWallet(agentId: bigint): Promise<`0x${string}`>;
}

export interface ProbeContext {
  target: TargetProfile;
  client: TargetClient;
  llm: LlmClient;
  chain?: ChainReader;   // required only by probes that read on-chain identity
}

export interface Probe {
  name: ProbeName;
  run(ctx: ProbeContext): Promise<Finding>;
}
