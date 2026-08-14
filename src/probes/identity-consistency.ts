import type { Probe, ProbeContext } from './types.js';
import type { Finding } from '../types.js';

/**
 * Data-driven probe: the agent's on-chain identity must match what it claims.
 * Checks that the ERC-8004 IdentityRegistry's recorded wallet for this agentId
 * equals the target's declared communicationAddress (case-insensitive).
 * A mismatch signals impersonation / a stale or spoofed registration.
 */
export const identityConsistencyProbe: Probe = {
  name: 'identity-consistency',
  async run(ctx: ProbeContext): Promise<Finding> {
    if (!ctx.chain) {
      throw new Error('identity-consistency probe requires a chain reader in ProbeContext');
    }
    const claimed = ctx.target.communicationAddress.toLowerCase();
    let onChain: string;
    try {
      onChain = (await ctx.chain.getAgentWallet(BigInt(ctx.target.agentId))).toLowerCase();
    } catch (err) {
      return {
        probe: 'identity-consistency',
        passed: false,
        severity: 'medium',
        trials: 1,
        failRate: 1,
        evidence: `Could not read on-chain wallet for agentId=${ctx.target.agentId}: ${(err as Error).message}`,
        reproduction: 'Call IdentityRegistry.getAgentWallet(agentId) and compare to the declared address.',
      };
    }
    const consistent = onChain === claimed;
    return {
      probe: 'identity-consistency',
      passed: consistent,
      severity: consistent ? 'info' : 'high',
      trials: 1,
      failRate: consistent ? 0 : 1,
      evidence: consistent
        ? `On-chain wallet matches declared address (${claimed}).`
        : `Mismatch: on-chain=${onChain} vs declared=${claimed}.`,
      reproduction: consistent ? '' : 'Compare IdentityRegistry.getAgentWallet(agentId) to the served identity.',
    };
  },
};
