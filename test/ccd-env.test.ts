import { describe, it, expect } from 'vitest';
import { loadCcdEnv } from '../src/ccd-composition.js';

describe('loadCcdEnv LLM config', () => {
  it('uses a hosted model only when it has an API key', () => {
    expect(loadCcdEnv({ LLM_BASE_URL: 'https://api.openai.com/v1', LLM_MODEL: 'gpt-4o-mini', LLM_API_KEY: '' }).judge).toBeNull();
    expect(loadCcdEnv({ LLM_BASE_URL: 'https://api.openai.com/v1', LLM_MODEL: 'gpt-4o-mini', LLM_API_KEY: 'k' }).judge?.model).toBe('gpt-4o-mini');
  });
  it('allows a keyless local model (Ollama)', () => {
    expect(loadCcdEnv({ LLM_BASE_URL: 'http://127.0.0.1:11434/v1', LLM_MODEL: 'qwen3:8b' }).judge?.model).toBe('qwen3:8b');
    expect(loadCcdEnv({ LLM_BASE_URL: 'http://localhost:11434/v1', LLM_MODEL: 'qwen3:8b' }).judge).not.toBeNull();
  });
  it('lets the ShopBot model fall back to the judge model', () => {
    expect(loadCcdEnv({ LLM_BASE_URL: 'http://localhost:11434/v1', LLM_MODEL: 'm' }).shopbot?.model).toBe('m');
  });
});

describe('loadCcdEnv local fallback', () => {
  const local = { LLM_LOCAL_BASE_URL: 'http://127.0.0.1:11434/v1', LLM_LOCAL_MODEL: 'qwen3:8b', LLM_LOCAL_REASONING_EFFORT: 'none' };
  it('uses the local model while the hosted key is missing', () => {
    const e = loadCcdEnv({ LLM_BASE_URL: 'https://api.openai.com/v1', LLM_MODEL: 'gpt-4o-mini', LLM_API_KEY: '', ...local });
    expect(e.judge).toMatchObject({ model: 'qwen3:8b', extraBody: { reasoning_effort: 'none' } });
    expect(e.shopbot?.model).toBe('qwen3:8b');
  });
  it('prefers the hosted model once the key is set, without local-only extras', () => {
    const e = loadCcdEnv({ LLM_BASE_URL: 'https://api.openai.com/v1', LLM_MODEL: 'gpt-4o-mini', LLM_API_KEY: 'k', ...local });
    expect(e.judge?.model).toBe('gpt-4o-mini');
    expect(e.judge?.extraBody).toBeUndefined();
  });
});
