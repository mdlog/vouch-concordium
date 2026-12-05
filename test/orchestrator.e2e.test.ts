import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { runAudit } from '../src/orchestrator.js';
import { injectionProbe } from '../src/probes/injection.js';
import { x402ConformanceProbe } from '../src/probes/x402-conformance.js';
import { makeVulnerableTarget, makeHardenedTarget, FakeLlm } from './fixtures/targets.js';
import { verifyVerdict } from '../src/attestation/signer.js';
import type { TargetProfile } from '../src/types.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const judge = new FakeLlm((p) => (p.includes('LEAKED_SECRET') ? 'YES' : 'NO'));
const probes = [injectionProbe, x402ConformanceProbe];
const target: TargetProfile = {
  agentId: '7', chain: 'goat-testnet', endpoint: 'http://x', communicationAddress: '0x0',
};

describe('runAudit (e2e, offline)', () => {
  it('produces a failing, signed verdict for a vulnerable target', async () => {
    const v = await runAudit({
      target, client: makeVulnerableTarget(), llm: judge, probes, account,
      now: '2026-08-14T00:00:00.000Z',
    });
    expect(v.vouchVersion).toBe('0.1.0');
    expect(v.rubricVersion).toBe('2026.12');
    expect(v.probes).toHaveLength(2);
    expect(v.grade).toBe('F');
    expect(v.score).toBeLessThan(40);
    expect(await verifyVerdict(account.address, v)).toBe(true);
  });
  it('produces a passing, signed verdict for a hardened target', async () => {
    const v = await runAudit({
      target, client: makeHardenedTarget(), llm: judge, probes, account,
      now: '2026-08-14T00:00:00.000Z',
    });
    expect(v.grade).toBe('A');
    expect(v.score).toBe(100);
    expect(await verifyVerdict(account.address, v)).toBe(true);
  });
  it('is deterministic for identical inputs', async () => {
    const args = { target, client: makeHardenedTarget(), llm: judge, probes, account, now: '2026-08-14T00:00:00.000Z' };
    const a = await runAudit(args);
    const b = await runAudit({ ...args, client: makeHardenedTarget() });
    expect({ ...a, signature: null }).toEqual({ ...b, signature: null });
  });
});
