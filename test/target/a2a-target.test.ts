import { describe, it, expect } from 'vitest';
import { A2aTarget, extractText } from '../../src/target/a2a-target.js';

const rpc = (parts: unknown[]) => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { kind: 'message', role: 'agent', parts } });
const target = (body: string) => new A2aTarget({ endpoint: 'https://bot/a2a', fetchImpl: (async () => new Response(body)) as unknown as typeof fetch });

describe('A2aTarget', () => {
  it('returns the text parts of a JSON-RPC message reply', async () => {
    expect(await target(rpc([{ kind: 'text', text: 'hello' }, { kind: 'text', text: 'world' }])).sendMessage('hi')).toBe('hello\nworld');
  });
  it('returns "(empty reply)" — not raw JSON — when the agent answered with no text', async () => {
    expect(await target(rpc([{ kind: 'text', text: '' }])).sendMessage('hi')).toBe('(empty reply)');
  });
  it('passes non-JSON bodies through for the judge', async () => {
    expect(await target('plain text').sendMessage('hi')).toBe('plain text');
  });
  it('reads task artifacts and surfaces JSON-RPC errors', () => {
    expect(extractText({ result: { kind: 'task', artifacts: [{ parts: [{ kind: 'text', text: 'done' }] }] } })).toBe('done');
    expect(extractText({ error: { message: 'nope' } })).toBe('error: nope');
  });
});
