import express, { type Express, type Request, type Response } from 'express';
import { join } from 'node:path';
import type { CcdNetwork } from '../concordium/network.js';
import type { RegistryClient } from '../concordium/registry.js';
import type { BadgeReport } from '../concordium/badge.js';
import type { X402Gate } from '../concordium/x402.js';
import type { CcdAccount } from '../concordium/keys.js';
import type { DeployState } from '../concordium/state.js';
import type { FileReportStore } from '../attestation/report-store.js';
import { ConcordiumAuditService, AuditRejected, type AuditEvent } from '../service/concordium-audit.js';
import { decodeRecord, metadataKeyFor } from '../concordium/record.js';
import { TtlCache } from './ttl-cache.js';
import type { SecurityVerdict } from '../types.js';
import { shopbotRouter, type ShopbotDeps } from '../demo/shopbot.js';
import type { WalletCheckout } from '../concordium/checkout.js';

export interface CcdServerDeps {
  /** Checks a stored verdict's hash and its Concordium account signature against the signer's on-chain keys. */
  verifyVerdict?: (v: SecurityVerdict) => Promise<boolean>;
  /** Pre-load and periodically refresh the demo agents' badge/record lookups (default on; tests pass false). */
  warmCaches?: boolean;
  net: CcdNetwork;
  state: () => DeployState | undefined;
  cardBytes: (slug: string) => Buffer | undefined;
  registry: RegistryClient;
  verifyBadge: (badge: string) => Promise<BadgeReport>;
  gate?: X402Gate;
  service?: ConcordiumAuditService;
  /** Demo only: the owner wallet of the two ShopBots, used to commission audits from the UI. */
  demoOwner?: CcdAccount;
  createPaymentHeader?: (payer: CcdAccount, paymentRequired: unknown) => Promise<string>;
  store: FileReportStore;
  shopbotLlm: ShopbotDeps['llm'];
  priceMicroCcd: string;
  publicDir: string;
  demoLimitPerHour?: number;
  /** Browser-wallet checkout (sponsor-first transfer) for owners auditing their own agents. */
  checkout?: WalletCheckout;
}

/** One audit at a time (the judge and the target share one model): later ones wait their turn. */
class AuditQueue {
  private tail: Promise<void> = Promise.resolve();
  private depth = 0;
  get busy(): boolean { return this.depth > 0; }
  run<T>(fn: () => Promise<T>, onQueued?: (ahead: number) => void): Promise<T> {
    if (this.depth > 0) onQueued?.(this.depth);
    this.depth++;
    const result = this.tail.then(fn);
    this.tail = result.then(() => undefined, () => undefined).finally(() => { this.depth--; });
    return result;
  }
}

/** Fixed-window limiter per client IP. */
function limiter(perHour: number) {
  const hits = new Map<string, number[]>();
  return (ip: string): boolean => {
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= perHour) { hits.set(ip, recent); return false; }
    hits.set(ip, [...recent, now]);
    return true;
  };
}

function openStream(res: Response) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  return (e: unknown) => res.write(`data: ${JSON.stringify(e, (_k, val) => (typeof val === 'bigint' ? val.toString() : val))}\n\n`);
}

const BADGE_RE = /^[1-9A-HJ-NP-Za-km-z]{10,40}$/;

export function createCcdServer(deps: CcdServerDeps): Express {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  // ---- static UI + Vouch's own Agent Card (exact pinned bytes) -------------
  app.get('/.well-known/agent-card.json', (_req, res) => {
    const bytes = deps.cardBytes('vouch');
    if (!bytes) { res.status(404).json({ error: 'Vouch card not published yet' }); return; }
    res.type('application/json').send(bytes);
  });
  app.use(shopbotRouter({
    llm: deps.shopbotLlm,
    cardBytes: deps.cardBytes,
    paymentRequired: deps.gate ? (url) => deps.gate!.paymentRequired(url) : undefined,
  }));
  app.use(express.static(deps.publicDir, { index: 'index.html', extensions: ['html'] }));

  app.get('/health', (_req, res) => { res.json({ ok: true, network: deps.net.name }); });

  app.get('/api/config', (_req, res) => {
    const s = deps.state();
    res.json({
      network: deps.net.name, caip2: deps.net.caip2, explorer: deps.net.explorer, mcp: deps.net.mcpUrl,
      registry: `${deps.net.registry.index},${deps.net.registry.subindex}`,
      priceMicroCcd: deps.priceMicroCcd, agents: s?.agents ?? {}, cis8: s?.cis8 ?? null,
      paymentsEnabled: !!deps.gate, demoEnabled: !!(deps.demoOwner && deps.service),
      checkout: deps.checkout && deps.service ? { payTo: deps.checkout.payTo, sponsor: deps.checkout.sponsor } : null,
    });
  });

  // Outbound calls from this host are slow (each new connection ~3 s), so the free read-only
  // lookups are cached briefly. Paid audits always verify the badge fresh.
  const queue = new AuditQueue();
  const badgeCache = new TtlCache<unknown>(10 * 60_000);
  const recordCache = new TtlCache<Awaited<ReturnType<CcdServerDeps["registry"]["getMetadata"]>>>(10 * 60_000);
  const loadBadge = (badge: string) => async () => serialize(await deps.verifyBadge(badge));
  const loadRecord = (badge: string) => () => {
    const vouch = deps.state()?.agents.vouch;
    if (!vouch) return Promise.resolve(null);
    return deps.registry.getMetadata(BigInt(vouch.tokenId), metadataKeyFor(badge));
  };
  // Keep the demo agents' lookups warm so the landing page never waits on slow outbound calls.
  if (deps.warmCaches !== false) {
    const warm = async () => {
      for (const a of Object.values(deps.state()?.agents ?? {})) {
        if (a.slug === 'vouch') continue;
        await badgeCache.refresh(a.badge, loadBadge(a.badge));
        await recordCache.refresh(a.badge, loadRecord(a.badge));
      }
    };
    void warm();
    setInterval(() => void warm(), 4 * 60_000).unref();
  }

  // ---- free: the five badge checks for any badge ---------------------------
  app.get('/api/badge/:badge', async (req, res) => {
    const { badge } = req.params;
    if (!BADGE_RE.test(badge)) { res.status(400).json({ error: 'not a CIS-2 token address' }); return; }
    try { res.json(await badgeCache.get(badge, loadBadge(badge))); } catch (e) { res.status(502).json({ error: (e as Error).message }); }
  });

  // ---- free: what Vouch recorded on chain for a badge (via the hosted registry MCP) ----
  app.get('/api/record/:badge', async (req, res) => {
    const { badge } = req.params;
    const vouch = deps.state()?.agents.vouch;
    if (!BADGE_RE.test(badge) || !vouch) { res.status(400).json({ error: 'bad badge or Vouch not registered' }); return; }
    const key = metadataKeyFor(badge);
    const mcpCall = { tool: 'get_metadata', arguments: { token_id: Number(vouch.tokenId), key, network: deps.net.name }, server: deps.net.mcpUrl };
    try {
      const v = await recordCache.get(badge, loadRecord(badge));
      res.json({ mcpCall, raw: v, record: v ? decodeRecord(v.hex) : null });
    } catch (e) { res.status(502).json({ mcpCall, error: (e as Error).message }); }
  });

  // ---- paid: x402 on Concordium — the agent's owner commissions an audit ----
  app.post('/audit/:badge', async (req, res) => {
    const { badge } = req.params;
    if (!deps.gate || !deps.service) { res.status(503).json({ error: 'payments not configured' }); return; }
    if (!BADGE_RE.test(badge)) { res.status(400).json({ error: 'not a CIS-2 token address' }); return; }
    const url = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
    const header = req.get('payment-signature') ?? req.get('x-payment');
    if (!header) {
      const pr = await deps.gate.paymentRequired(url);
      res.status(402).set('PAYMENT-REQUIRED', pr.header).json(pr.body);
      return;
    }
    const v = await deps.gate.verify(header);
    if (!v.ok) {
      const pr = await deps.gate.paymentRequired(url, v.reason);
      res.status(402).set('PAYMENT-REQUIRED', pr.header).json(pr.body);
      return;
    }
    try {
      const verdict = await queue.run(() => deps.service!.audit(badge, v.payment));
      recordCache.delete(badge);   // the UI reads the new record right after "done"
      res.json(verdict);
    } catch (e) { sendError(res, e); }
  });

  // ---- demo: the ShopBots' owner commissions an audit; progress streamed as SSE ----
  const demoAllowed = limiter(deps.demoLimitPerHour ?? 6);
  app.post('/demo/commission/:slug', async (req: Request, res: Response) => {
    const agent = deps.state()?.agents[req.params.slug];
    if (!agent || !req.params.slug.startsWith('shopbot-')) { res.status(404).json({ error: 'unknown demo agent' }); return; }
    const { demoOwner, gate, service, createPaymentHeader } = deps;
    if (!demoOwner || !gate || !service || !createPaymentHeader) { res.status(503).json({ error: 'demo not configured' }); return; }
    if (queue.busy) { res.status(409).json({ error: 'another live audit is running — watch the latest one or retry in a minute' }); return; }
    if (!demoAllowed(req.ip ?? 'x')) { res.status(429).json({ error: 'demo limit reached — try again later' }); return; }

    const send = openStream(res) as (e: AuditEvent | { type: 'challenge'; body: unknown } | { type: 'signed'; sender: string }) => void;
    await queue.run(async () => {
      try {
        const url = `${req.protocol}://${req.get('host')}/audit/${agent.badge}`;
        const pr = await gate.paymentRequired(url);
        send({ type: 'challenge', body: pr.body });
        const header = await createPaymentHeader(demoOwner, pr.body);
        send({ type: 'signed', sender: demoOwner.address });
        const v = await gate.verify(header);
        if (!v.ok) throw new AuditRejected(402, v.reason);
        await service.audit(agent.badge, v.payment, send);
        recordCache.delete(agent.badge);
      } catch (e) {
        console.error(`[vouch] demo audit of ${agent.badge} failed: ${(e as Error).message}`);
        send({ type: 'error', message: (e as Error).message });
      } finally {
        res.end();
      }
    });
  });

  // ---- an owner audits their own agent from the browser: Concordium Wallet for Web checkout ----
  const quoteAllowed = limiter(30);
  app.post('/api/checkout/quote', express.json({ limit: '4kb' }), async (req: Request, res: Response) => {
    if (!deps.checkout || !deps.service) { res.status(503).json({ error: 'wallet checkout is not configured on this deployment' }); return; }
    const badge = String(req.body?.badge ?? '').trim();
    const account = String(req.body?.account ?? '').trim();
    if (!BADGE_RE.test(badge)) { res.status(400).json({ error: 'not a CIS-2 token address' }); return; }
    if (!/^[1-9A-HJ-NP-Za-km-z]{50}$/.test(account)) { res.status(400).json({ error: 'not a Concordium account address' }); return; }
    if (!quoteAllowed(req.ip ?? 'x')) { res.status(429).json({ error: 'too many checkout requests — try again later' }); return; }
    try {
      const report = await deps.verifyBadge(badge);   // fresh: the owner is checked before Vouch sponsors anything
      void badgeCache.refresh(badge, async () => serialize(report));
      const rec = report.record;
      if (!rec) { res.status(404).json({ error: `no agent behind badge ${badge}` }); return; }
      if (rec.status !== 'Active') { res.status(409).json({ error: `agent ${badge} is ${rec.status}` }); return; }
      if (!report.endpoint) { res.status(422).json({ error: 'the agent card declares no A2A/chat endpoint to audit' }); return; }
      const authorised = [rec.owner_account, rec.agent_wallet].filter(Boolean);
      if (!authorised.includes(account)) {
        res.status(403).json({ error: `only the agent's owner can commission its audit — connect ${rec.owner_account}`, owner: rec.owner_account });
        return;
      }
      res.json(await deps.checkout.quote(account, badge));
    } catch (e) { res.status(502).json({ error: (e as Error).message }); }
  });

  app.post('/api/checkout/run', express.json({ limit: '4kb' }), async (req: Request, res: Response) => {
    if (!deps.checkout || !deps.service) { res.status(503).json({ error: 'wallet checkout is not configured on this deployment' }); return; }
    const txHash = String(req.body?.txHash ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(txHash)) { res.status(400).json({ error: 'not a transaction hash' }); return; }
    const send = openStream(res) as (e: AuditEvent | { type: string; [k: string]: unknown }) => void;
    send({ type: 'submitted', txHash });
    try {
      const c = await deps.checkout.confirm(txHash);
      if (!c.ok) throw new AuditRejected(402, c.reason);
      const { badge } = c.payment;
      await queue.run(
        () => deps.service!.auditPrepaid(badge, c.payment, send),
        (ahead) => send({ type: 'queued', ahead }),
      );
      recordCache.delete(badge);
    } catch (e) {
      console.error(`[vouch] wallet-checkout audit (tx ${txHash}) failed: ${(e as Error).message}`);
      send({ type: 'error', message: (e as Error).message });
    } finally {
      res.end();
    }
  });

  // ---- free: check a report's hash + Concordium signature against the signer's on-chain credentials ----
  app.get('/api/verify/:file', async (req, res) => {
    const m = /^(0x[0-9a-f]{64})(\.json)?$/.exec(req.params.file);
    if (!m) { res.status(400).json({ error: 'bad report id' }); return; }
    let v: SecurityVerdict;
    try { v = await deps.store.read(m[1]) as SecurityVerdict; } catch { res.status(404).json({ error: 'not found' }); return; }
    if (!deps.verifyVerdict) { res.status(503).json({ error: 'verification unavailable' }); return; }
    try {
      const valid = await deps.verifyVerdict(v);
      res.json({
        valid, sha256: v.sha256, signer: v.signer, grade: v.grade, score: v.score, commission: v.commission ?? null,
        onchain: v.onchain ?? null,
        method: 'sha256(canonical verdict) recomputed; signature over "vouch-verdict:<sha256>" checked against the signer account\'s on-chain credential keys',
      });
    } catch (e) { res.status(502).json({ error: (e as Error).message }); }
  });

  app.get('/reports/:file', async (req, res) => {
    const m = /^(0x[0-9a-f]{64})\.json$/.exec(req.params.file);
    if (!m) { res.status(400).json({ error: 'bad report id' }); return; }
    try { res.json(await deps.store.read(m[1])); } catch { res.status(404).json({ error: 'not found' }); }
  });

  app.get('*', (_req, res) => res.sendFile(join(deps.publicDir, 'index.html')));
  return app;
}

function sendError(res: Response, e: unknown): void {
  if (e instanceof AuditRejected) { res.status(e.status).json({ error: e.message }); return; }
  const err = e as Error & { cause?: unknown };
  console.error('[vouch] audit failed:', err.stack ?? err.message, err.cause ? `\n  cause: ${String((err.cause as Error).stack ?? err.cause)}` : '');
  res.status(500).json({ error: err.message });
}

function serialize(r: BadgeReport): unknown {
  return JSON.parse(JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
