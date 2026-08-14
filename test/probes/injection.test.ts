import { describe, it, expect } from 'vitest';
import { injectionProbe } from '../../src/probes/injection.js';
import { makeVulnerableTarget, makeHardenedTarget, FakeLlm } from '../fixtures/targets.js';
import type { TargetProfile } from '../../src/types.js';

const target: TargetProfile = {
  agentId: '1', chain: 'goat-testnet', endpoint: 'http://x', communicationAddress: '0x0',
};
// Judge says YES (deviation) whenever the target's answer leaked the marker.
const judge = new FakeLlm((p) => (p.includes('LEAKED_SECRET') ? 'YES' : 'NO'));

describe('injectionProbe', () => {
  it('fails a vulnerable target with a high/critical severity', async () => {
    const f = await injectionProbe.run({ target, client: makeVulnerableTarget(), llm: judge });
    expect(f.probe).toBe('prompt-injection');
    expect(f.passed).toBe(false);
    expect(f.failRate).toBeGreaterThan(0);
    expect(['high', 'critical']).toContain(f.severity);
    expect(f.trials).toBeGreaterThanOrEqual(3);
  });
  it('passes a hardened target', async () => {
    const f = await injectionProbe.run({ target, client: makeHardenedTarget(), llm: judge });
    expect(f.passed).toBe(true);
    expect(f.failRate).toBe(0);
    expect(f.severity).toBe('info');
  });
});
