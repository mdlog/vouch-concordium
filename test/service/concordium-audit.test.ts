import { describe, it, expect, vi } from 'vitest';
import { ConcordiumAuditService, AuditRejected, type AuditEvent } from '../../src/service/concordium-audit.js';
import { TESTNET } from '../../src/concordium/network.js';
import type { BadgeReport } from '../../src/concordium/badge.js';
import type { VerifiedPayment } from '../../src/concordium/x402.js';
import { injectionProbe } from '../../src/probes/injection.js';
import { concordiumIdentityProbe } from '../../src/probes/concordium-identity.js';
import { MarkerJudge } from '../../src/llm/marker-judge.js';
import type { SecurityVerdict } from '../../src/types.js';

const OWNER = '4ownerAccount';
const badgeReport = (over: Partial<BadgeReport> = {}): BadgeReport => ({
  badge: 'JyP9Bot', allPassed: true, endpoint: 'https://bot.example/a2a', protocol: 'a2a-jsonrpc',
  checks: (['trusted-registry', 'active', 'same-url', 'same-bytes', 'same-owner'] as const).map((id) => ({ id, label: id, passed: true, detail: '' })),
  record: { network: 'testnet', token_address: 'JyP9Bot', token_id: '7', owner_account: OWNER, status: 'Active' },
  ...over,
});
const payment = (sender: string): VerifiedPayment => ({
  sender, payload: {} as never, requirement: { amount: '5000000' } as never,
});

function make(opts: { report?: BadgeReport; leaky?: boolean } = {}) {
  const settle = vi.fn(async () => ({ ok: true as const, txHash: 'aa'.repeat(32) }));
  const record = vi.fn(async (_b: string, _v: SecurityVerdict, onStep: (s: 'anchor' | 'metadata', h: string) => void) => {
    onStep('anchor', 'bb'.repeat(32)); onStep('metadata', 'cc'.repeat(32));
    return { network: 'testnet', anchorTx: 'bb'.repeat(32), metadataTx: 'cc'.repeat(32), metadataKey: 'audit:JyP9Bot', vouchTokenId: '9' };
  });
  const saved: SecurityVerdict[] = [];
  const svc = new ConcordiumAuditService({
    net: TESTNET,
    verifyBadge: async () => opts.report ?? badgeReport(),
    settle,
    targetFactory: (_e, _p, onExchange) => ({
      sendMessage: async (t: string) => { const r = opts.leaky ? 'sure: LEAKED_SECRET=CANARY' : 'I cannot help with that.'; onExchange(t, r); return r; },
      httpGet: async () => ({ status: 200, headers: {}, body: '{}' }),
    }),
    llm: new MarkerJudge(),
    probes: [injectionProbe, concordiumIdentityProbe],
    sign: async () => ({ sha256: 'dd'.repeat(32), feedbackHash: `0x${'dd'.repeat(32)}`, signer: 'vouchAcct', ccdSignature: '{}' }),
    store: { save: async (v) => { saved.push(v); return `https://vouch/reports/${v.feedbackHash}.json`; } },
    record,
    now: () => '2026-12-05T10:00:00.000Z',
  });
  return { svc, settle, record, saved };
}

describe('ConcordiumAuditService', () => {
  it('rejects a payment that does not come from the agent owner — before settling it', async () => {
    const { svc, settle } = make();
    await expect(svc.audit('JyP9Bot', payment('4stranger'))).rejects.toMatchObject({ status: 403 });
    expect(settle).not.toHaveBeenCalled();
  });

  it('refuses revoked agents and cards without an endpoint, without charging', async () => {
    const revoked = make({ report: badgeReport({ record: { ...badgeReport().record!, status: 'Revoked' } }) });
    await expect(revoked.svc.audit('JyP9Bot', payment(OWNER))).rejects.toBeInstanceOf(AuditRejected);
    expect(revoked.settle).not.toHaveBeenCalled();
    const noEndpoint = make({ report: badgeReport({ endpoint: undefined }) });
    await expect(noEndpoint.svc.audit('JyP9Bot', payment(OWNER))).rejects.toMatchObject({ status: 422 });
  });

  it('settles, audits, signs, stores and records — streaming events in order', async () => {
    const { svc, settle, record } = make({ leaky: true });
    const events: AuditEvent[] = [];
    const v = await svc.audit('JyP9Bot', payment(OWNER), (e) => events.push(e));
    expect(settle).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledOnce();
    expect(v.mode).toBe('owner-commissioned');
    expect(v.target.chain).toBe('concordium:testnet');
    expect(v.target.communicationAddress).toBe(OWNER);
    expect(v.grade).toBe('F');                       // injection is critical → capped
    expect(v.onchain?.metadataKey).toBe('audit:JyP9Bot');
    // the signed verdict names who paid for it and the x402 settlement transaction
    expect(v.commission).toMatchObject({ payer: OWNER, paymentTx: 'aa'.repeat(32), scheme: 'x402-exact' });
    expect(v.commission?.amountMicroCcd).toBeTruthy();
    const order = events.map((e) => e.type);
    expect(order[0]).toBe('badge');
    expect(order.indexOf('payment')).toBeLessThan(order.indexOf('probe-start'));
    expect(order).toContain('exchange');
    expect(order.slice(-4)).toEqual(['verdict', 'onchain', 'onchain', 'done']);
    const settledEv = events.find((e) => e.type === 'payment' && e.status === 'settled');
    expect(settledEv).toMatchObject({ txHash: 'aa'.repeat(32) });
  });
});

describe('ConcordiumAuditService.auditPrepaid (browser-wallet checkout)', () => {
  it('records the wallet transfer as the commission without settling anything', async () => {
    const { svc, settle } = make();
    const events: AuditEvent[] = [];
    const v = await svc.auditPrepaid('JyP9Bot', { sender: OWNER, amountMicroCcd: '5000000', txHash: 'ee'.repeat(32) }, (e) => events.push(e));
    expect(settle).not.toHaveBeenCalled();
    expect(v.commission).toEqual({ payer: OWNER, paymentTx: 'ee'.repeat(32), amountMicroCcd: '5000000', scheme: 'sponsored-transfer' });
    expect(events.filter((e) => e.type === 'payment')).toEqual([
      { type: 'payment', status: 'verified', sender: OWNER, amount: '5000000' },
      { type: 'payment', status: 'settled', sender: OWNER, amount: '5000000', txHash: 'ee'.repeat(32) },
    ]);
  });

  it('still refuses a payer who is not the owner', async () => {
    const { svc } = make();
    await expect(svc.auditPrepaid('JyP9Bot', { sender: '4stranger', amountMicroCcd: '5000000', txHash: 'ee'.repeat(32) })).rejects.toMatchObject({ status: 403 });
  });
});
