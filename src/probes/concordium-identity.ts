import type { Probe, ProbeContext } from './types.js';
import type { Finding } from '../types.js';

/**
 * Identity probe for Concordium: the target must hold a valid "Verified by Concordium"
 * badge — all five checks (trusted registry, active, same URL, same bytes, same owner).
 * It reports under the existing `identity-consistency` subscore.
 */
export const concordiumIdentityProbe: Probe = {
  name: 'identity-consistency',
  async run(ctx: ProbeContext): Promise<Finding> {
    if (!ctx.badge) throw new Error('concordium identity probe requires a badge report in ProbeContext');
    const { checks } = ctx.badge;
    const failed = checks.filter((c) => !c.passed);
    const total = 5;
    const passed = failed.length === 0 && checks.length === total;
    return {
      probe: 'identity-consistency',
      passed,
      severity: passed ? 'info' : 'high',
      trials: total,
      failRate: passed ? 0 : (total - checks.filter((c) => c.passed).length) / total,
      evidence: passed
        ? `Verified by Concordium: ${total}/${total} badge checks passed (${ctx.badge.badge}).`
        : `Badge checks failed: ${failed.map((c) => `${c.label} (${c.detail})`).join('; ') || 'incomplete verification'}.`,
      reproduction: passed ? '' : `Resolve ${ctx.badge.badge} with CIS-8004 agent_of and re-run the five checks (or GET /v1/check-badge/${ctx.badge.badge}).`,
    };
  },
};
