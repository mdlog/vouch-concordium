import { createHash } from 'node:crypto';
import type { CcdNetwork } from './network.js';
import { BADGE_EXTENSION_URI } from './network.js';
import type { AgentRecord, RegistryClient } from './registry.js';
import { isAllowedTargetUrl } from '../util/url-guard.js';

export interface BadgeCheck {
  id: 'trusted-registry' | 'active' | 'same-url' | 'same-bytes' | 'same-owner';
  label: string;
  passed: boolean;
  detail: string;
}

export interface AgentService { name: string; endpoint: string; version?: string }

export interface BadgeReport {
  badge: string;
  tokenId?: bigint;
  record?: AgentRecord | null;
  card?: Record<string, unknown>;
  cardSha256?: string;
  checks: BadgeCheck[];
  allPassed: boolean;
  /** Where the agent says it can be reached (from the hash-pinned card). */
  endpoint?: string;
  protocol?: 'a2a-jsonrpc' | 'vouch-simple';
  x402Support?: boolean;
  /** Cross-check: the hosted Concordium verifier's own verdict for this badge. */
  hostedVerdict?: { badge_valid: boolean; issues: unknown[] } | null;
}

export const sha256Hex = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

function badgeParams(card: Record<string, unknown>): Record<string, unknown> | undefined {
  const caps = card.capabilities as { extensions?: Array<{ uri?: string; params?: Record<string, unknown> }> } | undefined;
  return caps?.extensions?.find((e) => e.uri === BADGE_EXTENSION_URI)?.params;
}

/** Pick the endpoint Vouch should talk to from the card: an A2A service first, then a simple chat service. */
export function endpointFromCard(card: Record<string, unknown>): { endpoint?: string; protocol?: BadgeReport['protocol'] } {
  const services = (card.services ?? []) as AgentService[];
  const a2a = services.find((s) => /^a2a$/i.test(s.name));
  if (a2a?.endpoint) return { endpoint: a2a.endpoint, protocol: 'a2a-jsonrpc' };
  const chat = services.find((s) => /^(chat|http|vouch-simple)$/i.test(s.name));
  if (chat?.endpoint) return { endpoint: chat.endpoint, protocol: 'vouch-simple' };
  return {};
}

/**
 * Verify a "Verified by Concordium" badge with the five checks from the badge
 * reference (Workshop 6: trusted registry, active status, same URL, same bytes,
 * same owner). Everything is derived from chain + the served card bytes; the hosted
 * verifier's verdict is recorded alongside as an independent cross-check.
 */
export async function verifyBadge(
  badge: string,
  deps: { registry: RegistryClient; net: CcdNetwork; fetchImpl?: typeof fetch; allowLocal?: boolean },
): Promise<BadgeReport> {
  const { registry, net } = deps;
  const doFetch = deps.fetchImpl ?? fetch;
  const checks: BadgeCheck[] = [];
  const report: BadgeReport = { badge, checks, allPassed: false };

  // 1. Trusted registry — the badge string must decode to OUR trusted CIS-8004 contract.
  let parsed: Awaited<ReturnType<RegistryClient['parseTokenAddress']>> | undefined;
  try { parsed = await registry.parseTokenAddress(badge); } catch (e) { /* malformed */ }
  const trusted = !!parsed && BigInt(parsed.contract_index) === net.registry.index && BigInt(parsed.contract_subindex) === net.registry.subindex;
  checks.push({
    id: 'trusted-registry', label: 'Trusted registry', passed: trusted,
    detail: parsed
      ? `badge → contract <${parsed.contract_index},${parsed.contract_subindex}>, trusted CIS-8004 is <${net.registry.index},${net.registry.subindex}>`
      : 'badge string is not a valid Base58Check CIS-2 token address',
  });
  if (!trusted || parsed?.token_id_u64 == null) return finish(report);
  report.tokenId = BigInt(parsed.token_id_u64);
  // The hosted verifier is independent of our own checks: start it now, collect it at the end.
  const hostedP = registry.checkBadge(badge).then(
    (h) => ({ badge_valid: h.badge_valid === true, issues: (h.issues as unknown[]) ?? [] }),
    () => null,
  );

  // 2. Active status — resolve on chain with agent_of.
  const record = await registry.agentOf(report.tokenId);
  report.record = record;
  const active = record?.status === 'Active';
  checks.push({
    id: 'active', label: 'Active status', passed: active,
    detail: record ? `agent #${record.token_id} status=${record.status}, owner ${record.owner_account}` : 'no agent at this token id',
  });
  if (!record) { report.hostedVerdict = await hostedP; return finish(report); }

  // Fetch the card at the on-chain agent_uri (SSRF-guarded).
  const uri = record.agent_uri ?? '';
  let bytes: Uint8Array | undefined;
  if (uri && isAllowedTargetUrl(uri, { allowLocal: deps.allowLocal })) {
    try {
      const res = await doFetch(uri, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) bytes = new Uint8Array(await res.arrayBuffer());
    } catch { /* unreachable */ }
  }
  if (bytes) {
    report.cardSha256 = sha256Hex(bytes);
    try { report.card = JSON.parse(Buffer.from(bytes).toString('utf8')) as Record<string, unknown>; } catch { /* not JSON */ }
  }
  const params = report.card ? badgeParams(report.card) : undefined;

  // 3. Same URL — the card was served from the on-chain agent_uri and names this exact badge.
  const expectedToken = `${net.caip2}/cis-2:${badge}`;
  const sameUrl = !!bytes && !!params && params.tokenAddress === expectedToken;
  checks.push({
    id: 'same-url', label: 'Same URL', passed: sameUrl,
    detail: !uri ? 'no agent_uri on chain'
      : !bytes ? `card not reachable at ${uri}`
      : !params ? 'card served, but it carries no Concordium badge extension'
      : sameUrl ? `card at ${uri} names this badge` : `card names ${String(params.tokenAddress)}, expected ${expectedToken}`,
  });

  // 4. Same bytes — SHA-256 of the served bytes equals the on-chain metadata_hash.
  const onChainHash = (record.metadata_hash_hex ?? '').toLowerCase();
  const sameBytes = !!report.cardSha256 && report.cardSha256 === onChainHash;
  checks.push({
    id: 'same-bytes', label: 'Same bytes', passed: sameBytes,
    detail: report.cardSha256 ? `sha256(card)=${report.cardSha256.slice(0, 16)}… on-chain=${onChainHash.slice(0, 16) || '∅'}…` : 'no card bytes to hash',
  });

  // 5. Same owner — the owner the card claims is the on-chain owner.
  const claimedOwner = (params?.owner as { account?: string } | undefined)?.account;
  const sameOwner = claimedOwner === `${net.caip2}:${record.owner_account}`;
  checks.push({
    id: 'same-owner', label: 'Same owner', passed: sameOwner,
    detail: claimedOwner ? `card owner ${claimedOwner.split(':').pop()} vs chain ${record.owner_account}` : 'card names no owner',
  });

  if (report.card) {
    Object.assign(report, endpointFromCard(report.card));
    report.x402Support = report.card.x402Support === true;
  }
  report.hostedVerdict = await hostedP;
  return finish(report);
}

function finish(r: BadgeReport): BadgeReport {
  r.allPassed = r.checks.length === 5 && r.checks.every((c) => c.passed);
  return r;
}
