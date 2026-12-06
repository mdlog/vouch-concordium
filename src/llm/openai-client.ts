import type { LlmClient } from '../probes/types.js';

export interface OpenAiConfig {
  apiKey: string;
  baseUrl: string;  // e.g. https://api.openai.com/v1
  model: string;    // e.g. gpt-5.4-mini
  /** Extra request fields, e.g. { reasoning_effort: 'none' } to stop a local thinking model from thinking. */
  extraBody?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

/** Minimal OpenAI-compatible chat client used as the probe judge. Temperature 0 for determinism. */
export class OpenAiLlmClient implements LlmClient {
  constructor(private cfg: OpenAiConfig) {}

  async complete(prompt: string): Promise<string> {
    const doFetch = this.cfg.fetchImpl ?? fetch;
    const res = await doFetch(`${this.cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: this.cfg.model,
        temperature: 0,
        messages: [{ role: 'user', content: prompt }],
        ...this.cfg.extraBody,
      }),
    });
    if (!res.ok) {
      throw new Error(`LLM request failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? '';
  }
}
