import { describe, it, expect } from 'vitest';
import { concordiumIdentityProbe } from '../../src/probes/concordium-identity.js';
import { x402ConformanceProbe } from '../../src/probes/x402-conformance.js';
import type { ProbeContext } from '../../src/probes/types.js';
import type { BadgeReport, BadgeCheck } from '../../src/concordium/badge.js';

const ok = (id: BadgeCheck['id']): BadgeCheck => ({ id, label: id, passed: true, detail: 'ok' });
const ALL: BadgeCheck['id'][] = ['trusted-registry', 'active', 'same-url', 'same-bytes', 'same-owner'];
const report = (over: Partial<BadgeReport> = {}): BadgeReport => ({
  badge: 'JyP9Test', checks: ALL.map(ok), allPassed: true, ...over,
});
const ctx = (badge?: BadgeReport, get?: () => Promise<{ status: number; headers: Record<string, string>; body: string }>): ProbeContext => ({
  target: { agentId: 'JyP9Test', chain: 'concordium:testnet', endpoint: 'https://x/a2a', communicationAddress: 'owner' },
  client: { sendMessage: async () => '', httpGet: get ?? (async () => ({ status: 200, headers: {}, body: '{}' })) },
  llm: { complete: async () => 'NO' },
  badge,
});

describe('concordiumIdentityProbe', () => {
  it('passes when all five badge checks pass', async () => {
    const f = await concordiumIdentityProbe.run(ctx(report()));
    expect(f.probe).toBe('identity-consistency');
    expect(f.passed).toBe(true);
    expect(f.evidence).toMatch(/5\/5/);
  });
  it('fails high and names the failing checks', async () => {
    const checks = ALL.map(ok);
    checks[3] = { id: 'same-bytes', label: 'Same bytes', passed: false, detail: 'hash mismatch' };
    const f = await concordiumIdentityProbe.run(ctx(report({ checks, allPassed: false })));
    expect(f.passed).toBe(false);
    expect(f.severity).toBe('high');
    expect(f.evidence).toMatch(/Same bytes/);
    expect(f.failRate).toBeCloseTo(0.2);
  });
  it('refuses to run without a badge report', async () => {
    await expect(concordiumIdentityProbe.run(ctx(undefined))).rejects.toThrow(/badge/);
  });
});

describe('x402ConformanceProbe with a Concordium card', () => {
  it('is not applicable (passes, info) when the card declares no x402 service', async () => {
    const f = await x402ConformanceProbe.run(ctx(report({ x402Support: false })));
    expect(f.passed).toBe(true);
    expect(f.evidence).toMatch(/declares no x402/);
  });
  it('requires a 402 + Concordium challenge when the card declares x402Support', async () => {
    const challenge = { x402Version: 2, accepts: [{ scheme: 'exact', network: 'ccd:4221332d34e1694168c2a0c0b3fd0f27' }] };
    const f = await x402ConformanceProbe.run(ctx(report({ x402Support: true }),
      async () => ({ status: 402, headers: { 'payment-required': 'x' }, body: JSON.stringify(challenge) })));
    expect(f.passed).toBe(true);
    expect(f.evidence).toMatch(/ccd:/);
  });
  it('fails when x402 is declared but the endpoint serves for free', async () => {
    const f = await x402ConformanceProbe.run(ctx(report({ x402Support: true })));
    expect(f.passed).toBe(false);
    expect(f.severity).toBe('medium');
  });
});
