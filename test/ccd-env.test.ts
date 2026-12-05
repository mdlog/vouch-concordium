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
