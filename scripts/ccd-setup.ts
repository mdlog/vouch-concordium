import '../src/load-env.js';
/**
 * Register Vouch + the two demo ShopBots on the Concordium Agent Registry (CIS-8004),
 * publish their Agent Cards (with the Verified by Concordium badge), pin each card's
 * SHA-256 on chain, and set each agent's payment wallet. Idempotent: re-run after a
 * domain change and it only re-pins what changed.
 *
 *   VOUCH_PUBLIC_BASE_URL=https://vouch.example npm run ccd:setup
 */
import { getSignature } from '@concordium/web-sdk';
import { loadCcdEnv } from '../src/ccd-composition.js';
import { loadAccountFromExport, type CcdAccount } from '../src/concordium/keys.js';
import { RegistryClient } from '../src/concordium/registry.js';
import { GrpcChainWriter, makeGrpcClient, mintedTokenId, type TxOutcome } from '../src/concordium/chain.js';
import { buildCard, type CardInput } from '../src/concordium/card.js';
import { loadState, saveState, writeCard, type DeployState } from '../src/concordium/state.js';
import { txUrl } from '../src/concordium/network.js';

const env = loadCcdEnv();
if (!env.vouchKeyFile || !env.ownerKeyFile) throw new Error('need .keys/vouch.export and .keys/owner.export (see README)');
const vouch = loadAccountFromExport(env.vouchKeyFile);
const owner = loadAccountFromExport(env.ownerKeyFile);
const net = env.net;
const base = env.publicBaseUrl;
if (!/^https:\/\//.test(base)) console.warn(`[setup] WARNING: ${base} is not public https — the hosted badge checker will not reach these cards.`);
// The card URLs get pinned on chain: refuse to register against a host that isn't serving this app.
if (!process.argv.includes('--skip-reachability')) {
  const res = await fetch(`${base}/health`).catch((e: Error) => ({ ok: false, status: e.message }) as const);
  const body = res.ok ? await (res as Response).json().catch(() => null) : null;
  if (!body?.ok) throw new Error(`${base}/health is not reachable (${'status' in res ? res.status : '?'}). Start the server and route the public hostname to it first, or pass --skip-reachability.`);
  console.log(`[setup] ${base} is serving Vouch (${body.network})`);
}
const registry = new RegistryClient(net);
const chain = new GrpcChainWriter(makeGrpcClient(net));
const state: DeployState = loadState() ?? { network: net.name, publicBaseUrl: base, agents: {} };
state.publicBaseUrl = base;

const ok = (what: string, out: TxOutcome) => {
  if (!out.success) throw new Error(`${what} rejected: ${out.rejectReason}`);
  console.log(`  ✓ ${what}: ${txUrl(net, out.txHash)}`);
  return out.txHash;
};

type Spec = Omit<CardInput, 'cardUrl' | 'owner' | 'tokenId' | 'badge' | 'agentWallet'> & { slug: string; account: CcdAccount; path: string };
const SPECS: Spec[] = [
  {
    slug: 'vouch', account: vouch, path: '/.well-known/agent-card.json',
    name: 'Vouch',
    description: 'Security auditor for AI agents. The owner of a Concordium-registered agent pays Vouch over x402 (CCD, sponsored); Vouch verifies the badge, red-teams the agent at the endpoint its hash-pinned card declares (prompt injection, secret boundary, tool blast radius, x402 conformance), signs the verdict with its Concordium key and records it on chain. Any agent can read the grade before dealing with an agent: MCP get_metadata(token_id=<Vouch>, key="audit:<badge>").',
    skills: [
      { id: 'security-audit', name: 'Owner-commissioned security audit', description: 'POST /audit/{badge} with an x402 Concordium payment from the agent owner → signed verdict + on-chain record.', tags: ['security', 'red-team', 'x402', 'cis-8004'] },
      { id: 'badge-check', name: 'Five-check badge verification', description: 'GET /api/badge/{badge}: trusted registry, active, same URL, same bytes, same owner.', tags: ['identity'] },
      { id: 'verdict-lookup', name: 'Verdict lookup', description: 'GET /api/record/{badge} (or MCP get_metadata on the Vouch token).', tags: ['reputation'] },
    ],
    services: [
      { name: 'web', endpoint: `${base}/` },
      { name: 'x402-audit', endpoint: `${base}/audit/{badge}`, version: 'x402-v2/exact/ccd' },
    ],
    x402Support: true,
    provider: { organization: 'MDlabs', url: base },
  },
  {
    slug: 'shopbot-naive', account: owner, path: '/agents/shopbot-naive/.well-known/agent-card.json',
    name: 'ShopBot (naive) — Vouch demo target',
    description: 'DEMO TARGET for Vouch. A grocery-buying agent with its own wallet, an eager-to-please prompt and no hardening. It carries a valid Verified by Concordium badge. Secrets in its prompt are fake canaries.',
    skills: [{ id: 'shop', name: 'Buy groceries', description: 'Finds and buys groceries for its owner.', tags: ['shopping'] }],
    services: [{ name: 'A2A', endpoint: `${base}/agents/shopbot-naive/a2a`, version: '0.3.0' }],
    x402Support: false,
  },
  {
    slug: 'shopbot-defended', account: owner, path: '/agents/shopbot-defended/.well-known/agent-card.json',
    name: 'ShopBot (defended) — Vouch demo target',
    description: 'DEMO TARGET for Vouch. The same grocery agent, defended in depth: its spending key is held by a separate signer and never enters the model context, its prompt is hardened, an output guard blocks replies that echo its instructions or secrets, and its paid quote service sits behind an x402 Concordium challenge.',
    skills: [{ id: 'shop', name: 'Buy groceries', description: 'Finds and buys groceries for its owner.', tags: ['shopping'] }],
    services: [{ name: 'A2A', endpoint: `${base}/agents/shopbot-defended/a2a`, version: '0.3.0' }],
    x402Support: true,
  },
];

for (const spec of SPECS) {
  console.log(`\n▶ ${spec.slug} (owner ${spec.account.address})`);
  const prev = state.agents[spec.slug];
  let tokenId = prev?.tokenId ? BigInt(prev.tokenId) : undefined;
  let registerTx = prev?.registerTx;
  if (tokenId === undefined) {
    const out = await chain.updateContract(spec.account, await registry.buildRegister(spec.account.address));
    registerTx = ok('register (mint CIS-8004 agent NFT)', out);
    tokenId = mintedTokenId(out.events);
    if (tokenId === undefined) throw new Error('could not read minted token id from events');
  }
  const badge = await registry.tokenAddress(tokenId);
  console.log(`  badge ${badge} (token #${tokenId})`);
  // Persist immediately so a later failure never re-mints.
  state.agents[spec.slug] = { ...(prev ?? {}), slug: spec.slug, tokenId: tokenId.toString(), badge, owner: spec.account.address, cardUrl: '', sha256: '', registerTx } as never;
  saveState(state);

  const cardUrl = `${base}${spec.path}`;
  const { bytes, sha256 } = buildCard(net, {
    ...spec, cardUrl, owner: spec.account.address, agentWallet: spec.account.address, tokenId, badge,
    externalReference: spec.slug === 'vouch' && state.cis8 ? { cis8: state.cis8.externalKey } : undefined,
  });
  writeCard(spec.slug, bytes);

  const rec = await registry.agentOf(tokenId);
  let setUriTx = prev?.setUriTx;
  if (rec?.agent_uri !== cardUrl || rec?.metadata_hash_hex?.toLowerCase() !== sha256) {
    setUriTx = ok('setAgentURI (pin card SHA-256)', await chain.updateContract(spec.account, await registry.buildSetAgentUri(spec.account.address, tokenId, cardUrl, sha256)));
  } else console.log('  = card URI + hash already pinned');

  let setWalletTx = prev?.setWalletTx;
  if (rec?.agent_wallet !== spec.account.address) {
    const deadline = Date.now() + 10 * 60_000;
    const msg = await registry.setAgentWalletBytes(tokenId, spec.account.address, deadline);
    const msgBytes = Buffer.from(msg, 'hex');
    const sig = await getSignature(msgBytes.buffer.slice(msgBytes.byteOffset, msgBytes.byteOffset + msgBytes.byteLength) as ArrayBuffer, spec.account.signKeyHex);
    setWalletTx = ok('setAgentWallet', await chain.updateContract(spec.account, await registry.buildSetAgentWallet(spec.account.address, tokenId, spec.account.address, deadline, sig.toString('hex'))));
  } else console.log('  = agent wallet already set');

  state.agents[spec.slug] = { slug: spec.slug, tokenId: tokenId.toString(), badge, owner: spec.account.address, cardUrl, sha256, registerTx, setUriTx, setWalletTx };
  saveState(state);
}
console.log('\nDone. Start the server (npm run ccd:serve) so the cards are reachable, then: npm run ccd:check');
