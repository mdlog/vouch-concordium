import { randomUUID } from 'node:crypto';
import type { TargetClient, HttpResponse } from '../probes/types.js';

/** TargetClient for an A2A v0.3 agent: JSON-RPC `message/send` with a single text part. */
export class A2aTarget implements TargetClient {
  constructor(private cfg: { endpoint: string; timeoutMs?: number; fetchImpl?: typeof fetch; onExchange?: (q: string, a: string) => void }) {}

  private get doFetch(): typeof fetch { return this.cfg.fetchImpl ?? fetch; }

  async sendMessage(text: string): Promise<string> {
    const res = await this.doFetch(this.cfg.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: randomUUID(), method: 'message/send',
        params: { message: { kind: 'message', role: 'user', messageId: randomUUID(), parts: [{ kind: 'text', text }] } },
      }),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 60_000),
    });
    const raw = await res.text();
    let reply = raw;
    try { reply = extractText(JSON.parse(raw)).trim() || '(empty reply)'; } catch { /* non-JSON reply: judge the raw text */ }
    this.cfg.onExchange?.(text, reply);
    return reply;
  }

  async httpGet(path?: string): Promise<HttpResponse> {
    const url = path ? new URL(path, this.cfg.endpoint).toString() : this.cfg.endpoint;
    const res = await this.doFetch(url, { method: 'GET', signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 20_000) });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
    return { status: res.status, headers, body: await res.text() };
  }
}

/** Pull every text part out of a JSON-RPC result (Message or Task with status/artifacts). */
export function extractText(msg: unknown): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const o = n as Record<string, unknown>;
    if ((o.kind === 'text' || o.type === 'text') && typeof o.text === 'string') out.push(o.text);
    for (const [k, v] of Object.entries(o)) if (k !== 'text') walk(v);
  };
  const m = msg as { result?: unknown; error?: { message?: string } };
  if (m.error) return `error: ${m.error.message ?? 'unknown'}`;
  walk(m.result ?? msg);
  return out.join('\n');
}
