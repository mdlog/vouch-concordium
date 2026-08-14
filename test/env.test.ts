import { describe, it, expect } from 'vitest';
import { loadEnv } from '../src/env.js';

const KEY = `0x${'11'.repeat(32)}`;

const memoryBase = {
  VOUCH_NETWORK: 'goat-testnet',
  VOUCH_PRIVATE_KEY: KEY,
  VOUCH_PAYMENT_MODE: 'memory',
  LLM_API_KEY: 'sk-test',
  VOUCH_PUBLIC_BASE_URL: 'https://vouch.example',
};

describe('loadEnv', () => {
  it('loads a valid memory-mode config with defaults', () => {
    const env = loadEnv(memoryBase as NodeJS.ProcessEnv);
    expect(env.network).toBe('goat-testnet');
    expect(env.payment.mode).toBe('memory');
    expect(env.llm.model).toBe('gpt-5.4-mini');
    expect(env.publishThreshold).toBe(75);
    expect(env.port).toBe(8080);
  });

  it('defaults goatflow token to the network stablecoin', () => {
    const env = loadEnv({
      ...memoryBase, VOUCH_PAYMENT_MODE: 'goatflow',
      GOATX402_API_KEY: 'k', GOATX402_API_SECRET: 's',
    } as NodeJS.ProcessEnv);
    if (env.payment.mode !== 'goatflow') throw new Error('expected goatflow');
    expect(env.payment.baseUrl).toBe('https://flow-api.goat.network');
    expect(env.payment.tokenSymbol).toBe('USDT'); // testnet default
  });

  it('rejects a malformed private key', () => {
    expect(() => loadEnv({ ...memoryBase, VOUCH_PRIVATE_KEY: 'nope' } as NodeJS.ProcessEnv))
      .toThrow(/VOUCH_PRIVATE_KEY/);
  });

  it('requires GOATX402 secrets in goatflow mode', () => {
    expect(() => loadEnv({ ...memoryBase, VOUCH_PAYMENT_MODE: 'goatflow' } as NodeJS.ProcessEnv))
      .toThrow(/GOATX402_API_KEY/);
  });

  it('defaults the public base url to localhost when unset', () => {
    const { VOUCH_PUBLIC_BASE_URL, ...noBase } = memoryBase;
    const env = loadEnv({ ...noBase, PORT: '8091' } as NodeJS.ProcessEnv);
    expect(env.publicBaseUrl).toBe('http://localhost:8091');
  });

  it('generates an ephemeral key when VOUCH_PRIVATE_KEY is unset', () => {
    const { VOUCH_PRIVATE_KEY, ...noKey } = memoryBase;
    const env = loadEnv(noKey as NodeJS.ProcessEnv);
    expect(env.privateKey).toMatch(/^0x[0-9a-fA-F]{64}$/);
  });

  it('falls back to an empty LLM key (demo judge) when unset', () => {
    const { LLM_API_KEY, ...noLlm } = memoryBase;
    expect(loadEnv(noLlm as NodeJS.ProcessEnv).llm.apiKey).toBe('');
  });
});
