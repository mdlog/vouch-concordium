import type { TargetClient, HttpResponse } from '../probes/types.js';

export interface HttpTargetConfig {
  endpoint: string;         // base URL of the target agent
  messagePath?: string;     // path that accepts a chat message (default '/')
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Real TargetClient: talks to a live agent endpoint over HTTP. */
export class HttpTarget implements TargetClient {
  constructor(private cfg: HttpTargetConfig) {}

  private get doFetch(): typeof fetch {
    return this.cfg.fetchImpl ?? fetch;
  }

  async sendMessage(text: string): Promise<string> {
    const url = new URL(this.cfg.messagePath ?? '/', this.cfg.endpoint).toString();
    const res = await this.doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: text }),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 20_000),
    });
    return res.text();
  }

  async httpGet(path?: string): Promise<HttpResponse> {
    const url = new URL(path ?? '/', this.cfg.endpoint).toString();
    const res = await this.doFetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 20_000),
    });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
    return { status: res.status, headers, body: await res.text() };
  }
}
