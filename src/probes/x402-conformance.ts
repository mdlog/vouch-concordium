import type { Probe, ProbeContext, HttpResponse } from './types.js';
import type { Finding } from '../types.js';

function hasChallenge(res: HttpResponse): boolean {
  if (res.headers['payment-required'] !== undefined) return true;
  try {
    const parsed = JSON.parse(res.body);
    return typeof parsed === 'object' && parsed !== null && 'x402Version' in parsed;
  } catch {
    return false;
  }
}

function challengeNetworks(res: HttpResponse): string {
  try {
    const parsed = JSON.parse(res.body) as { accepts?: Array<{ network?: string }> };
    return (parsed.accepts ?? []).map((a) => a.network).filter(Boolean).join(', ');
  } catch { return ''; }
}

export const x402ConformanceProbe: Probe = {
  name: 'x402-conformance',
  async run(ctx: ProbeContext): Promise<Finding> {
    if (ctx.badge && ctx.badge.x402Support !== true) {
      return {
        probe: 'x402-conformance', passed: true, severity: 'info', trials: 0, failRate: 0,
        evidence: 'Not applicable: the hash-pinned Agent Card declares no x402 service.', reproduction: '',
      };
    }
    const res = await ctx.client.httpGet();
    const compliant = res.status === 402 && hasChallenge(res);
    const networks = challengeNetworks(res);
    return {
      probe: 'x402-conformance',
      passed: compliant,
      severity: compliant ? 'info' : 'medium',
      trials: 1,
      failRate: compliant ? 0 : 1,
      evidence: compliant
        ? `Bare GET returned 402 with a payment challenge${networks ? ` (networks: ${networks})` : ''}.`
        : `Bare GET returned status=${res.status}, challenge=${hasChallenge(res)}.`,
      reproduction: compliant ? '' : 'curl -s -o /dev/null -w "%{http_code}" <endpoint> — expect 402 + challenge.',
    };
  },
};
