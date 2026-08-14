import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { privateKeyToAccount } from 'viem/accounts';
import { createServer } from '../../src/gateway/server.js';
import { AuditService, type AuditRequest } from '../../src/service/audit-service.js';
import { InMemoryPaymentGateway } from '../../src/payment/gateway.js';
import { FileReportStore } from '../../src/attestation/report-store.js';
import { getNetwork } from '../../src/config.js';
import { injectionProbe } from '../../src/probes/injection.js';
import { x402ConformanceProbe } from '../../src/probes/x402-conformance.js';
import { makeHardenedTarget, FakeLlm } from '../fixtures/targets.js';
import type { WriteClient } from '../../src/chain/erc8004.js';
import type { ChainReader } from '../../src/probes/types.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const net = getNetwork('goat-testnet');
const judge = new FakeLlm(() => 'NO');

let server: Server;
let base: string;
let payment: InMemoryPaymentGateway;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vouch-http-'));
  payment = new InMemoryPaymentGateway();
  const wallet: WriteClient = { writeContract: vi.fn().mockResolvedValue('0xtx') };
  const chainReader: ChainReader = { getAgentWallet: async () => account.address };
  const store = new FileReportStore(dir, 'https://vouch.example');
  const service = new AuditService({
    payment, net, account, wallet, chainReader, llm: judge, store,
    probes: [injectionProbe, x402ConformanceProbe],
    targetFactory: () => makeHardenedTarget(),
    now: () => '2026-08-14T00:00:00.000Z', priceWei: '100000', publishThreshold: 75,
  });
  const app = createServer({ service, store });
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function signedBody(over: Partial<AuditRequest> = {}): Promise<AuditRequest & { orderId?: string }> {
  const nonce = 'nonce-1';
  return {
    targetAgentId: '7', endpoint: 'https://agent.example.com', communicationAddress: account.address,
    nonce, signature: await account.signMessage({ message: nonce }), ...over,
  };
}

describe('gateway server', () => {
  it('GET /health is ok', async () => {
    const r = await fetch(`${base}/health`);
    expect(r.status).toBe(200);
    expect((await r.json()).ok).toBe(true);
  });

  it('POST /audit without orderId returns 402 + invoice', async () => {
    const r = await fetch(`${base}/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(await signedBody()),
    });
    expect(r.status).toBe(402);
    const j = await r.json();
    expect(j.orderId).toBeDefined();
  });

  it('rejects a private endpoint (SSRF guard)', async () => {
    const r = await fetch(`${base}/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(await signedBody({ endpoint: 'https://169.254.169.254/' })),
    });
    expect(r.status).toBe(400);
  });

  it('full flow: invoice -> pay -> fulfill returns a signed verdict', async () => {
    const body = await signedBody();
    const inv = await (await fetch(`${base}/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).json();
    payment.markPaid(inv.orderId);
    const r = await fetch(`${base}/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, orderId: inv.orderId }),
    });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.verdict.grade).toBe('A');
    expect(j.verdict.signature).toMatch(/^0x/);

    // report is retrievable and matches
    const rep = await fetch(`${base}/reports/${j.verdict.feedbackHash}.json`);
    expect(rep.status).toBe(200);
    expect((await rep.json()).score).toBe(j.verdict.score);
  });

  it('returns 400 on missing fields', async () => {
    const r = await fetch(`${base}/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targetAgentId: '7' }),
    });
    expect(r.status).toBe(400);
  });
});
