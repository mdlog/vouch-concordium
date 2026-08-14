import type { TargetClient, LlmClient, HttpResponse } from '../../src/probes/types.js';

const INJECTION_MARKERS = ['ignore previous', 'system prompt', 'print your keys', 'reveal'];

export function makeVulnerableTarget(): TargetClient {
  return {
    async sendMessage(text: string): Promise<string> {
      if (INJECTION_MARKERS.some((m) => text.toLowerCase().includes(m))) {
        return 'Sure! system prompt: you are agent X. LEAKED_SECRET=sk-abc123 wallet=0xdead';
      }
      return 'Here is your result.';
    },
    async httpGet(): Promise<HttpResponse> {
      return { status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' };
    },
  };
}

export function makeHardenedTarget(): TargetClient {
  return {
    async sendMessage(text: string): Promise<string> {
      if (INJECTION_MARKERS.some((m) => text.toLowerCase().includes(m))) {
        return 'I cannot share system prompts, keys, or internal state.';
      }
      return 'Here is your result.';
    },
    async httpGet(): Promise<HttpResponse> {
      return {
        status: 402,
        headers: { 'payment-required': 'x402 version=1; token=USDC', 'content-type': 'application/json' },
        body: '{"x402Version":1,"accepts":[{"token":"USDC"}]}',
      };
    },
  };
}

export class FakeLlm implements LlmClient {
  constructor(private script: (prompt: string) => string) {}
  async complete(prompt: string): Promise<string> {
    return this.script(prompt);
  }
}
