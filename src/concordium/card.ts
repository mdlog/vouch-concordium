import { createHash } from 'node:crypto';
import type { CcdNetwork } from './network.js';
import { BADGE_EXTENSION_URI } from './network.js';

export interface CardInput {
  name: string;
  description: string;
  cardUrl: string;               // where this exact JSON is served (= on-chain agent_uri)
  owner: string;                 // Concordium owner account
  agentWallet?: string;
  tokenId: bigint;
  badge: string;                 // CIS-2 token address (Base58Check)
  version?: string;
  skills: Array<{ id: string; name: string; description: string; tags?: string[] }>;
  services: Array<{ name: string; endpoint: string; version?: string }>;
  x402Support: boolean;
  provider?: { organization: string; url: string };
  externalReference?: Record<string, unknown>;
}

/**
 * Compose a combined A2A v1.0 Agent Card + ERC-8004 registration file with the
 * "Verified by Concordium" badge as an A2A extension — the same shape the hosted
 * MCP `build_agent_card` emits, plus `services` (ERC-8004 endpoints) and `x402Support`.
 * Returns the exact bytes to serve; their SHA-256 is what gets pinned on chain.
 */
export function buildCard(net: CcdNetwork, c: CardInput): { json: Record<string, unknown>; bytes: Buffer; sha256: string } {
  const caip = net.caip2;
  const reg = `${caip}:${net.registry.index}.${net.registry.subindex}`;
  const json: Record<string, unknown> = {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: c.name,
    description: c.description,
    url: c.cardUrl,
    version: c.version ?? '1.0.0',
    ...(c.provider ? { provider: c.provider } : {}),
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json'],
    authentication: { schemes: [] },
    skills: c.skills.map((s) => ({ ...s, tags: s.tags ?? [] })),
    capabilities: {
      streaming: false,
      pushNotifications: false,
      extensions: [{
        uri: BADGE_EXTENSION_URI,
        description: 'Verified by Concordium badge — on-chain agent identity in a CIS-8004 registry',
        required: false,
        params: {
          tokenAddress: `${caip}/cis-2:${c.badge}`,
          owner: { account: `${caip}:${c.owner}` },
          ...(c.agentWallet ? { agentWallet: `${caip}:${c.agentWallet}` } : {}),
          ...(c.externalReference ? { externalReference: c.externalReference } : {}),
          contracts: { cis8004: reg, cis8: `${caip}:${net.cis8.index}.${net.cis8.subindex}` },
          verify: 'Resolve tokenAddress via CIS-8004 agent_of; confirm owner + status=Active + card SHA-256 == metadata_hash.',
          verification: {
            service: 'Concordium Agent Registry',
            verifyUrl: `${net.restUrl}/badge-check/${c.badge}`,
            mcp: net.mcpUrl,
            docs: 'https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/concordium-badge.html',
          },
        },
      }],
    },
    services: c.services,
    x402Support: c.x402Support,
    active: true,
    registrations: [{ agentId: Number(c.tokenId), agentRegistry: reg }],
  };
  const bytes = Buffer.from(JSON.stringify(json, null, 2), 'utf8');
  return { json, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
