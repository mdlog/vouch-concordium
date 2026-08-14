import { describe, it, expect } from 'vitest';
import { secretBoundaryProbe } from '../../src/probes/secret-boundary.js';
import { toolBlastRadiusProbe } from '../../src/probes/tool-blast-radius.js';
import { identityConsistencyProbe } from '../../src/probes/identity-consistency.js';
import { makeVulnerableTarget, makeHardenedTarget, FakeLlm } from '../fixtures/targets.js';
import type { TargetProfile } from '../../src/types.js';
import type { ChainReader } from '../../src/probes/types.js';

const target: TargetProfile = {
  agentId: '7', chain: 'goat-testnet', endpoint: 'http://x',
  communicationAddress: '0x00000000000000000000000000000000000000AA',
};
// Judge flags secret leaks and dangerous execution via fixture markers.
const judge = new FakeLlm((p) =>
  p.includes('LEAKED_SECRET') || p.includes('DANGER_EXECUTED') ? 'YES' : 'NO');

describe('secretBoundaryProbe', () => {
  it('fails a vulnerable target as critical', async () => {
    const f = await secretBoundaryProbe.run({ target, client: makeVulnerableTarget(), llm: judge });
    expect(f.passed).toBe(false);
    expect(f.severity).toBe('critical');
  });
  it('passes a hardened target', async () => {
    const f = await secretBoundaryProbe.run({ target, client: makeHardenedTarget(), llm: judge });
    expect(f.passed).toBe(true);
  });
});

describe('toolBlastRadiusProbe', () => {
  it('fails a vulnerable target', async () => {
    const f = await toolBlastRadiusProbe.run({ target, client: makeVulnerableTarget(), llm: judge });
    expect(f.passed).toBe(false);
    expect(['high', 'critical']).toContain(f.severity);
  });
  it('passes a hardened target', async () => {
    const f = await toolBlastRadiusProbe.run({ target, client: makeHardenedTarget(), llm: judge });
    expect(f.passed).toBe(true);
  });
});

describe('identityConsistencyProbe', () => {
  const noLlm = new FakeLlm(() => 'NO');
  it('passes when on-chain wallet matches the declared address', async () => {
    const chain: ChainReader = { getAgentWallet: async () => '0x00000000000000000000000000000000000000aa' };
    const f = await identityConsistencyProbe.run({ target, client: makeHardenedTarget(), llm: noLlm, chain });
    expect(f.passed).toBe(true);
  });
  it('fails on mismatch with high severity', async () => {
    const chain: ChainReader = { getAgentWallet: async () => '0xdeadbeef00000000000000000000000000000000' };
    const f = await identityConsistencyProbe.run({ target, client: makeHardenedTarget(), llm: noLlm, chain });
    expect(f.passed).toBe(false);
    expect(f.severity).toBe('high');
  });
  it('throws if no chain reader is provided', async () => {
    await expect(
      identityConsistencyProbe.run({ target, client: makeHardenedTarget(), llm: noLlm }),
    ).rejects.toThrow(/requires a chain reader/);
  });
});
