import { tokenAddressFromBase58 } from '@concordium/web-sdk';
import type { CcdNetwork } from './network.js';
import type { ContractCall } from './chain.js';

/** On-chain CIS-8004 agent record as returned by the hosted MCP `agent_of` / `agent_by_token_address`. */
export interface AgentRecord {
  network: string;
  token_address: string;
  token_id: string;
  token_id_u64?: number;
  owner_account: string;
  agent_uri?: string | null;
  metadata_hash_hex?: string | null;
  agent_wallet?: string | null;
  external_reference?: unknown;
  status: 'Active' | 'Revoked' | string;
  registered_at?: string;
}

export interface MetadataValue { hex: string; text?: string | null }

/**
 * Client for the hosted Concordium Agent Registry MCP server (JSON-RPC `tools/call`).
 * The server holds no keys: every `build*` returns a sign-ready ContractCall that
 * Vouch signs itself (see ChainWriter).
 */
export class RegistryClient {
  private retryDelayMs: number;

  constructor(private net: CcdNetwork, private fetchImpl: typeof fetch = fetch, opts: { retryDelayMs?: number } = {}) {
    this.retryDelayMs = opts.retryDelayMs ?? 600;
  }

  private id = 0;

  /** Calls a hosted MCP tool; network errors, 429 and 5xx are retried (3 attempts), 4xx are not. */
  async call<T = unknown>(tool: string, args: Record<string, unknown>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try { return await this.callOnce<T>(tool, args); } catch (e) {
        const transient = !(e instanceof McpHttpError) || e.status === 429 || e.status >= 500;
        if (!transient || attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, this.retryDelayMs * attempt));
      }
    }
  }

  private async callOnce<T>(tool: string, args: Record<string, unknown>): Promise<T> {
    const res = await this.fetchImpl(this.net.mcpUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: ++this.id, method: 'tools/call',
        params: { name: tool, arguments: { ...args, network: this.net.name } },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new McpHttpError(`registry MCP ${tool}: HTTP ${res.status}`, res.status);
    const raw = await res.text();
    // Plain JSON, or a single SSE "data:" frame.
    const jsonText = raw.trimStart().startsWith('{') ? raw : (raw.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5);
    const msg = JSON.parse(jsonText) as {
      result?: { content?: Array<{ type: string; text?: string }>; isError?: boolean };
      error?: { message: string };
    };
    if (msg.error) throw new McpHttpError(`registry MCP ${tool}: ${msg.error.message}`, 400);
    const text = msg.result?.content?.find((c) => c.type === 'text')?.text ?? 'null';
    if (msg.result?.isError) throw new McpHttpError(`registry MCP ${tool}: ${text}`, 400);
    try { return JSON.parse(text) as T; } catch { return text as unknown as T; }
  }

  agentOf(tokenId: bigint | number): Promise<AgentRecord | null> {
    return this.call('agent_of', { token_id: Number(tokenId) });
  }
  agentByTokenAddress(badge: string): Promise<AgentRecord | null> {
    return this.call('agent_by_token_address', { token_address: badge });
  }
  checkBadge(badge: string): Promise<Record<string, unknown>> {
    return this.call('check_badge', { id: badge });
  }
  verifyAgentCard(tokenId: bigint | number): Promise<{ match: boolean | null } & Record<string, unknown>> {
    return this.call('verify_agent_card', { token_id: Number(tokenId), fetch: true });
  }
  async getMetadata(tokenId: bigint | number, key: string): Promise<MetadataValue | null> {
    const r = await this.call<Record<string, unknown> | null>('get_metadata', { token_id: Number(tokenId), key });
    if (!r) return null;
    const hex = (r.value_hex ?? r.hex ?? '') as string;
    if (!hex) return null;
    const text = Buffer.from(hex, 'hex').toString('utf8');
    return { hex, text: /^[\x20-\x7e]*$/.test(text) ? text : null };
  }
  async tokenAddress(tokenId: bigint | number): Promise<string> {
    const r = await this.call<{ token_address: string }>('token_address', {
      contract_index: Number(this.net.registry.index), contract_subindex: Number(this.net.registry.subindex), token_id: Number(tokenId),
    });
    return r.token_address;
  }
  /** Decode a badge (Base58Check CIS-2 token address) locally — no network, so it can't fail transiently. */
  async parseTokenAddress(badge: string): Promise<{ contract_index: number; contract_subindex: number; token_id_u64?: number | null }> {
    const t = tokenAddressFromBase58(badge);
    const id = Buffer.from(t.id, 'hex');
    return {
      contract_index: Number(t.contract.index), contract_subindex: Number(t.contract.subindex),
      token_id_u64: id.length === 8 ? Number(id.readBigUInt64LE(0)) : null,
    };
  }

  // ---- sign-ready builders -------------------------------------------------
  private async build(tool: string, args: Record<string, unknown>): Promise<ContractCall> {
    const p = await this.call<{
      contract_address: { index: number; subindex: number }; receive_name: string;
      parameter_hex: string; suggested_energy: number;
    }>(tool, args);
    if (!p?.parameter_hex) throw new Error(`${tool}: no parameter_hex in response`);
    return {
      contract: { index: BigInt(p.contract_address.index), subindex: BigInt(p.contract_address.subindex) },
      receiveName: p.receive_name,
      parameterHex: p.parameter_hex,
      energy: Math.max(p.suggested_energy ?? 30_000, 30_000),
    };
  }
  buildRegister(sender: string, opts: { agentUri?: string; metadataHashHex?: string } = {}): Promise<ContractCall> {
    return this.build('build_register', {
      sender, ...(opts.agentUri ? { agent_uri: opts.agentUri } : {}),
      ...(opts.metadataHashHex ? { metadata_hash_hex: opts.metadataHashHex } : {}),
    });
  }
  buildSetAgentUri(sender: string, tokenId: bigint | number, agentUri: string, metadataHashHex: string): Promise<ContractCall> {
    return this.build('build_set_agent_uri', { sender, token_id: Number(tokenId), agent_uri: agentUri, metadata_hash_hex: metadataHashHex });
  }
  async setAgentWalletBytes(tokenId: bigint | number, newWallet: string, deadlineMs: number): Promise<string> {
    const r = await this.call<{ bytes_hex: string }>('set_agent_wallet_canonical_bytes', {
      token_id: Number(tokenId), new_wallet: newWallet, deadline_unix_ms: deadlineMs,
    });
    return r.bytes_hex;
  }
  buildSetAgentWallet(sender: string, tokenId: bigint | number, newWallet: string, deadlineMs: number, signatureHex: string): Promise<ContractCall> {
    return this.build('build_set_agent_wallet', {
      sender, token_id: Number(tokenId), new_wallet: newWallet, deadline_unix_ms: deadlineMs, signature_hex: signatureHex,
    });
  }
  agentsByOwner(owner: string): Promise<{ agents?: AgentRecord[] } | AgentRecord[]> {
    return this.call('agents_by_owner', { owner_account: owner, limit: 100 });
  }
  cis8CanonicalBytes(args: Record<string, unknown>): Promise<{ bytes_hex: string }> {
    return this.call('build_cis8_canonical_bytes', args);
  }
  buildCis8Register(sender: string, externalKey: unknown, proof: unknown, metadata?: unknown): Promise<ContractCall> {
    return this.build('build_cis8_register', { sender, external_key: externalKey, proof, ...(metadata ? { metadata } : {}) });
  }
  ownerOfKey(externalKey: unknown): Promise<unknown> {
    return this.call('owner_of_key', { external_key: externalKey });
  }
  buildSetExternalReference(sender: string, tokenId: bigint | number, externalReference: unknown): Promise<ContractCall> {
    return this.build('build_set_external_reference', { sender, token_id: Number(tokenId), external_reference: externalReference });
  }
  buildSetMetadata(sender: string, tokenId: bigint | number, key: string, valueHex: string): Promise<ContractCall> {
    return this.build('build_set_metadata', { sender, token_id: Number(tokenId), key, value_hex: valueHex });
  }
}

/** A definitive answer from the MCP (HTTP status, or a tool/JSON-RPC error reported as 400). */
export class McpHttpError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
