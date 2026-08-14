import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { AuditService, PaymentRequiredError, OwnershipError, type AuditRequest } from '../../src/service/audit-service.js';
import { InMemoryPaymentGateway } from '../../src/payment/gateway.js';
import { FileReportStore } from '../../src/attestation/report-store.js';
import { getNetwork } from '../../src/config.js';
import { injectionProbe } from '../../src/probes/injection.js';
import { x402ConformanceProbe } from '../../src/probes/x402-conformance.js';
import { identityConsistencyProbe } from '../../src/probes/identity-consistency.js';
import { makeVulnerableTarget, makeHardenedTarget, FakeLlm } from '../fixtures/targets.js';
import type { WriteClient } from '../../src/chain/erc8004.js';
import type { ChainReader } from '../../src/probes/types.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const net = getNetwork('goat-testnet');
const judge = new FakeLlm((p) => (p.includes('LEAKED_SECRET') || p.includes('DANGER_EXECUTED') ? 'YES' : 'NO'));
const probes = [injectionProbe, x402ConformanceProbe, identityConsistencyProbe];

async function buildDeps(targetFactory: () => any) {
  const dir = await mkdtemp(join(tmpdir(), 'vouch-svc-'));
  const payment = new InMemoryPaymentGateway();
  const wallet: WriteClient = { writeContract: vi.fn().mockResolvedValue('0xtx') };
  const chainReader: ChainReader = { getAgentWallet: async () => account.address };
  return {
    payment,
    deps: {
      payment, net, account, wallet, chainReader, llm: judge,
      store: new FileReportStore(dir, 'https://vouch.example'),
      probes, targetFactory, now: () => '2026-08-14T00:00:00.000Z',
      priceWei: '100000', publishThreshold: 75,
    },
  };
}

async function signedRequest(endpoint: string): Promise<AuditRequest> {
  const nonce = 'vouch-nonce-1';
  return {
    targetAgentId: '7', endpoint, communicationAddress: account.address,
    nonce, signature: await account.signMessage({ message: nonce }),
  };
}

describe('AuditService', () => {
  it('rejects fulfill before payment with PaymentRequiredError', async () => {
    const { deps } = await buildDeps(() => makeHardenedTarget());
    const svc = new AuditService(deps);
    const req = await signedRequest('https://a');
    const inv = await svc.createInvoice(req);
    await expect(svc.fulfill(inv.orderId, req)).rejects.toBeInstanceOf(PaymentRequiredError);
  });

  it('rejects a bad ownership signature after payment', async () => {
    const { payment, deps } = await buildDeps(() => makeHardenedTarget());
    const svc = new AuditService(deps);
    const req = await signedRequest('https://a');
    const inv = await svc.createInvoice(req);
    payment.markPaid(inv.orderId);
    const forged = { ...req, signature: await account.signMessage({ message: 'wrong' }) as `0x${string}` };
    await expect(svc.fulfill(inv.orderId, forged)).rejects.toBeInstanceOf(OwnershipError);
  });

  it('audits a hardened target and PUBLISHES on-chain', async () => {
    const { payment, deps } = await buildDeps(() => makeHardenedTarget());
    const svc = new AuditService(deps);
    const req = await signedRequest('https://a');
    const inv = await svc.createInvoice(req);
    payment.markPaid(inv.orderId);
    const r = await svc.fulfill(inv.orderId, req);
    expect(r.verdict.grade).toBe('A');
    expect(r.published).toBe(true);
    expect(r.attestationTx).toBe('0xtx');
    expect(deps.wallet.writeContract).toHaveBeenCalledOnce();
  });

  it('audits a vulnerable target and keeps it PRIVATE (no on-chain write)', async () => {
    const { payment, deps } = await buildDeps(() => makeVulnerableTarget());
    const svc = new AuditService(deps);
    const req = await signedRequest('https://a');
    const inv = await svc.createInvoice(req);
    payment.markPaid(inv.orderId);
    const r = await svc.fulfill(inv.orderId, req);
    // injection + tool/secret exposure fail; identity happens to be consistent here.
    expect(r.verdict.probes.find((p) => p.probe === 'prompt-injection')?.passed).toBe(false);
    expect(r.verdict.score).toBeLessThan(75);         // below publish threshold
    expect(r.published).toBe(false);
    expect(deps.wallet.writeContract).not.toHaveBeenCalled();
  });
});
