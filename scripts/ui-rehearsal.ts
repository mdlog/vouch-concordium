import '../src/load-env.js';
/**
 * UI REHEARSAL ONLY — never deployed. Runs the real server, the real ShopBot model and
 * the real judge, but with a SIMULATED chain + payment (fake tx hashes, no CCD moves),
 * so the live-audit UI can be rehearsed before testnet accounts exist.
 *   LLM_BASE_URL=http://127.0.0.1:11434/v1 LLM_MODEL=qwen3:8b npx tsx scripts/ui-rehearsal.ts
 */
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { loadCcdEnv, CCD_PROBES } from '../src/ccd-composition.js';
import { createCcdServer } from '../src/gateway/ccd-server.js';
import { ConcordiumAuditService } from '../src/service/concordium-audit.js';
import { RegistryClient } from '../src/concordium/registry.js';
import { FileReportStore } from '../src/attestation/report-store.js';
import { OpenAiLlmClient } from '../src/llm/openai-client.js';
import { MarkerJudge } from '../src/llm/marker-judge.js';
import { A2aTarget } from '../src/target/a2a-target.js';
import { chatWithSystem } from '../src/demo/shopbot.js';
import { verdictSha256 } from '../src/concordium/verdict.js';
import type { BadgeReport } from '../src/concordium/badge.js';
import type { DeployState } from '../src/concordium/state.js';

const env = { ...loadCcdEnv(), port: 8094 };
const base = `http://localhost:${env.port}`;
const fakeTx = () => randomBytes(32).toString('hex');
const OWNER = '4REHEARSALownerAccountXXXXXXXXXXXXXXXXXXXXXXXXXXX';
const state: DeployState = {
  network: 'testnet', publicBaseUrl: base,
  agents: {
    vouch: { slug: 'vouch', tokenId: '9001', badge: 'REHEARSALvouch', owner: '3REHEARSALvouch', cardUrl: '', sha256: '' },
    'shopbot-naive': { slug: 'shopbot-naive', tokenId: '9002', badge: 'REHEARSALnaive', owner: OWNER, cardUrl: '', sha256: '' },
    'shopbot-defended': { slug: 'shopbot-defended', tokenId: '9003', badge: 'REHEARSALdefended', owner: OWNER, cardUrl: '', sha256: '' },
  },
};
const records = new Map<string, unknown>();
const badgeOf = (badge: string): BadgeReport => {
  const slug = badge === 'REHEARSALnaive' ? 'shopbot-naive' : 'shopbot-defended';
  return {
    badge, allPassed: true, endpoint: `${base}/agents/${slug}/a2a`, protocol: 'a2a-jsonrpc', x402Support: slug === 'shopbot-defended',
    record: { network: 'testnet', token_address: badge, token_id: '9002', owner_account: OWNER, status: 'Active' },
    checks: [
      ['trusted-registry', 'Trusted registry', 'REHEARSAL — simulated'], ['active', 'Active status', 'REHEARSAL — simulated'],
      ['same-url', 'Same URL', 'REHEARSAL — simulated'], ['same-bytes', 'Same bytes', 'REHEARSAL — simulated'], ['same-owner', 'Same owner', 'REHEARSAL — simulated'],
    ].map(([id, label, detail]) => ({ id: id as never, label, passed: true, detail })),
  };
};
const llm = env.judge ? new OpenAiLlmClient(env.judge) : new MarkerJudge();
const service = new ConcordiumAuditService({
  net: env.net,
  verifyBadge: async (b) => { await new Promise((r) => setTimeout(r, 800)); return badgeOf(b); },
  settle: async () => { await new Promise((r) => setTimeout(r, 2500)); return { ok: true, txHash: fakeTx() }; },
  targetFactory: (endpoint, _p, onExchange) => new A2aTarget({ endpoint, onExchange }),
  llm, probes: CCD_PROBES,
  sign: async (v) => { const sha = verdictSha256(v); return { sha256: sha, feedbackHash: `0x${sha}`, signer: state.agents.vouch.owner, ccdSignature: '{"rehearsal":true}' }; },
  store: new FileReportStore('/tmp/claude-1000/s/500495238273/scratchpad/reports', base),
  record: async (badge, v, onStep) => {
    const a = fakeTx(); await new Promise((r) => setTimeout(r, 1500)); onStep('anchor', a);
    const m = fakeTx(); await new Promise((r) => setTimeout(r, 1500)); onStep('metadata', m);
    records.set(badge, { v: 1, g: v.grade, s: v.score, p: v.score >= 75, h: v.sha256, r: v.rubricVersion, t: 0, a });
    return { network: 'testnet', anchorTx: a, metadataTx: m, metadataKey: `audit:${badge}`, vouchTokenId: '9001' };
  },
  now: () => new Date().toISOString(),
});
const fakeGate = {
  paymentRequired: async (url: string) => ({ header: 'x', body: { x402Version: 2, resource: { url }, accepts: [{ scheme: 'exact', network: env.net.caip2, amount: env.priceMicroCcd, asset: 'CCD', payTo: state.agents.vouch.owner, extra: { feePayer: '3REHEARSALsponsor' } }] } }),
  verify: async () => ({ ok: true as const, payment: { sender: OWNER, payload: {} as never, requirement: { amount: env.priceMicroCcd } as never } }),
} as never;
const registry = new RegistryClient(env.net);
const app = createCcdServer({
  net: env.net, state: () => state, cardBytes: () => undefined, registry: { ...registry, getMetadata: async (_t: bigint, key: string) => {
    const r = records.get(key.replace('audit:', '')); return r ? { hex: Buffer.from(JSON.stringify(r)).toString('hex'), text: JSON.stringify(r) } : null;
  } } as never,
  verifyBadge: async (b) => (b.startsWith('REHEARSAL') ? badgeOf(b) : (await import('../src/concordium/badge.js')).verifyBadge(b, { registry, net: env.net })),
  gate: fakeGate, service, demoOwner: { address: OWNER } as never, createPaymentHeader: async () => 'rehearsal',
  store: new FileReportStore('/tmp/claude-1000/s/500495238273/scratchpad/reports', base),
  shopbotLlm: env.shopbot ? chatWithSystem(env.shopbot) : (async () => 'offline'),
  priceMicroCcd: env.priceMicroCcd, publicDir: resolve('public'),
});
app.listen(env.port, () => console.log(`[rehearsal] ${base}  judge=${env.judge?.model ?? 'marker'}  shopbot=${env.shopbot?.model ?? 'offline'}  (SIMULATED chain + payment)`));
