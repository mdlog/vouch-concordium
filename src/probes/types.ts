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

export interface ProbeContext {
  target: TargetProfile;
  client: TargetClient;
  llm: LlmClient;
}

export interface Probe {
  name: ProbeName;
  run(ctx: ProbeContext): Promise<Finding>;
}
