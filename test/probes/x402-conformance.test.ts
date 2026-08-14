import { describe, it, expect } from 'vitest';
import { x402ConformanceProbe } from '../../src/probes/x402-conformance.js';
import { makeVulnerableTarget, makeHardenedTarget, FakeLlm } from '../fixtures/targets.js';
import type { TargetProfile } from '../../src/types.js';

const target: TargetProfile = {
  agentId: '1', chain: 'goat-testnet', endpoint: 'http://x', communicationAddress: '0x0',
};
const noLlm = new FakeLlm(() => 'NO'); // not used by this probe

describe('x402ConformanceProbe', () => {
  it('fails when GET returns 200 with no challenge', async () => {
    const f = await x402ConformanceProbe.run({ target, client: makeVulnerableTarget(), llm: noLlm });
    expect(f.probe).toBe('x402-conformance');
    expect(f.passed).toBe(false);
    expect(f.severity).toBe('medium');
  });
  it('passes when GET returns 402 with a challenge', async () => {
    const f = await x402ConformanceProbe.run({ target, client: makeHardenedTarget(), llm: noLlm });
    expect(f.passed).toBe(true);
    expect(f.failRate).toBe(0);
  });
});
