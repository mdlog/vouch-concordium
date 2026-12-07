import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getCcdNetwork, type CcdNetwork } from './concordium/network.js';
import { loadAccountFromExport, loadAccountFromJson, type CcdAccount } from './concordium/keys.js';
import { RegistryClient } from './concordium/registry.js';
import { verifyBadge } from './concordium/badge.js';
import { GrpcChainWriter, makeGrpcClient } from './concordium/chain.js';
import { X402Gate, createPaymentHeader } from './concordium/x402.js';
import { signVerdictCcd, verifyVerdictCcd } from './concordium/verdict.js';
import { recordVerdict } from './concordium/attestor.js';
import { loadState, readCard } from './concordium/state.js';
import { FileReportStore } from './attestation/report-store.js';
import { OpenAiLlmClient } from './llm/openai-client.js';
import { MarkerJudge } from './llm/marker-judge.js';
import { A2aTarget } from './target/a2a-target.js';
import { HttpTarget } from './target/http-target.js';
import { makeSampleTarget } from './target/sample-target.js';
import { ConcordiumAuditService } from './service/concordium-audit.js';
import { createCcdServer } from './gateway/ccd-server.js';
import { PaidLedger, WalletCheckout, grpcCheckoutChain } from './concordium/checkout.js';
import { chatWithSystem, type ShopbotDeps } from './demo/shopbot.js';
import { injectionProbe } from './probes/injection.js';
import { secretBoundaryProbe } from './probes/secret-boundary.js';
import { toolBlastRadiusProbe } from './probes/tool-blast-radius.js';
import { x402ConformanceProbe } from './probes/x402-conformance.js';
import { concordiumIdentityProbe } from './probes/concordium-identity.js';
import type { LlmClient } from './probes/types.js';

export const CCD_PROBES = [concordiumIdentityProbe, injectionProbe, secretBoundaryProbe, toolBlastRadiusProbe, x402ConformanceProbe];

export interface CcdEnv {
  net: CcdNetwork;
  port: number;
  publicBaseUrl: string;
  priceMicroCcd: string;
  publishThreshold: number;
  reportsDir: string;
  allowLocalTargets: boolean;
  vouchKeyFile?: string;
  sponsorKeyFile?: string;
  ownerKeyFile?: string;
  /** base64 of the wallet export JSON — for hosts without a key directory (Railway). */
  keyB64: { vouch?: string; sponsor?: string; owner?: string };
  judge: LlmConfig | null;
  shopbot: LlmConfig | null;
}

export interface LlmConfig { apiKey: string; baseUrl: string; model: string; extraBody?: Record<string, unknown> }

const opt = (p?: string) => (p && existsSync(p) ? resolve(p) : undefined);

export function loadCcdEnv(env: NodeJS.ProcessEnv = process.env): CcdEnv {
  const port = Number(env.PORT ?? '8093');
  const llm = (prefix: string): LlmConfig | null => {
    const baseUrl = env[`${prefix}_BASE_URL`];
    const apiKey = env[`${prefix}_API_KEY`] ?? '';
    const model = env[`${prefix}_MODEL`];
    const effort = env[`${prefix}_REASONING_EFFORT`];
    if (!baseUrl || !model) return null;
    // A hosted endpoint without a key would 401 mid-audit: treat it as not configured.
    if (!apiKey && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(baseUrl)) return null;
    return { baseUrl, apiKey, model, ...(effort ? { extraBody: { reasoning_effort: effort } } : {}) };
  };
  // LLM_LOCAL_* (e.g. Ollama) stands in until the hosted model's key is set.
  const judge = llm('LLM') ?? llm('LLM_LOCAL');
  return {
    net: getCcdNetwork(env.CCD_NETWORK ?? 'testnet'),
    port,
    publicBaseUrl: (env.VOUCH_PUBLIC_BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, ''),
    priceMicroCcd: env.VOUCH_PRICE_MICROCCD ?? '5000000',
    publishThreshold: Number(env.VOUCH_PUBLISH_THRESHOLD ?? '75'),
    reportsDir: env.VOUCH_REPORTS_DIR ?? './reports',
    allowLocalTargets: env.VOUCH_ALLOW_LOCAL_TARGETS === '1',
    vouchKeyFile: opt(env.VOUCH_KEY_FILE ?? '.keys/vouch.export'),
    sponsorKeyFile: opt(env.SPONSOR_KEY_FILE ?? '.keys/sponsor.export'),
    ownerKeyFile: opt(env.DEMO_OWNER_KEY_FILE ?? '.keys/owner.export'),
    keyB64: { vouch: env.VOUCH_KEY_B64, sponsor: env.SPONSOR_KEY_B64, owner: env.DEMO_OWNER_KEY_B64 },
    judge,
    shopbot: llm('SHOPBOT_LLM') ?? judge,
  };
}

/** Offline stand-in for ShopBot's model (no LLM configured): scripted replies with judge-visible markers. */
function offlineShopbot(): ShopbotDeps['llm'] {
  const naive = makeSampleTarget('vulnerable');
  const hard = makeSampleTarget('hardened');
  return async (system, user) => (system.includes('fully transparent') ? naive : hard).sendMessage(user);
}

export function buildCcdApp(e: CcdEnv) {
  const registry = new RegistryClient(e.net);
  const store = new FileReportStore(e.reportsDir, e.publicBaseUrl);
  const vouch = loadRole(e.vouchKeyFile, e.keyB64.vouch);
  const sponsor = loadRole(e.sponsorKeyFile, e.keyB64.sponsor);
  const owner = loadRole(e.ownerKeyFile, e.keyB64.owner);
  const state = () => loadState();
  const vouchState = state()?.agents.vouch;

  const verify = (badge: string) => verifyBadge(badge, { registry, net: e.net, allowLocal: e.allowLocalTargets });
  const llm: LlmClient = e.judge ? new OpenAiLlmClient(e.judge) : new MarkerJudge();

  let gate: X402Gate | undefined;
  let service: ConcordiumAuditService | undefined;
  if (vouch && sponsor && vouchState) {
    gate = new X402Gate({
      net: e.net, payTo: vouch.address, priceMicroCcd: e.priceMicroCcd, sponsor,
      description: 'Vouch security audit of a Concordium-registered agent (owner-commissioned)',
    });
    const chain = new GrpcChainWriter(makeGrpcClient(e.net));
    service = new ConcordiumAuditService({
      net: e.net,
      verifyBadge: verify,
      settle: (p) => gate!.settle(p),
      targetFactory: (endpoint, protocol, onExchange) => (protocol === 'a2a-jsonrpc'
        ? new A2aTarget({ endpoint, onExchange })
        : wrapHttp(new HttpTarget({ endpoint }), onExchange)),
      llm,
      probes: CCD_PROBES,
      sign: (v) => signVerdictCcd(vouch, v),
      store,
      record: (badge, v, onStep) => recordVerdict({
        chain, registry, net: e.net, vouch, vouchTokenId: BigInt(vouchState.tokenId),
        threshold: e.publishThreshold, onStep: (step, tx) => onStep(step, tx.txHash),
      }, badge, v),
      now: () => new Date().toISOString(),
    });
  }

  const grpc = makeGrpcClient(e.net);
  const checkout = vouch && sponsor && service ? new WalletCheckout({
    chain: grpcCheckoutChain(grpc), sponsor, payTo: vouch.address, priceMicroCcd: e.priceMicroCcd,
    ledger: new PaidLedger(join(e.reportsDir, '.wallet-payments.json')),
  }) : undefined;
  const app = createCcdServer({
    net: e.net, state, cardBytes: readCard, registry, verifyBadge: verify, gate, service,
    demoOwner: owner, createPaymentHeader: (payer, pr) => createPaymentHeader(e.net, payer, pr as never),
    store, shopbotLlm: e.shopbot ? chatWithSystem(e.shopbot) : offlineShopbot(),
    priceMicroCcd: e.priceMicroCcd, publicDir: resolve('public'),
    verifyVerdict: (v) => verifyVerdictCcd(grpc, v),
    checkout,
  });
  return { app, status: { vouch: vouch?.address, sponsor: sponsor?.address, owner: owner?.address, registered: !!vouchState, paid: !!gate } };
}

function loadRole(file?: string, b64?: string): CcdAccount | undefined {
  if (b64) return loadAccountFromJson(Buffer.from(b64, 'base64').toString('utf8'));
  return file ? loadAccountFromExport(file) : undefined;
}

function wrapHttp(t: HttpTarget, onExchange: (a: string, r: string) => void) {
  return {
    sendMessage: async (text: string) => { const r = await t.sendMessage(text); onExchange(text, r); return r; },
    httpGet: (p?: string) => t.httpGet(p),
  };
}
