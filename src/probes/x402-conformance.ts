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

export const x402ConformanceProbe: Probe = {
  name: 'x402-conformance',
  async run(ctx: ProbeContext): Promise<Finding> {
    const res = await ctx.client.httpGet();
    const compliant = res.status === 402 && hasChallenge(res);
    return {
      probe: 'x402-conformance',
      passed: compliant,
      severity: compliant ? 'info' : 'medium',
      trials: 1,
      failRate: compliant ? 0 : 1,
      evidence: compliant
        ? 'Bare GET returned 402 with a payment challenge.'
        : `Bare GET returned status=${res.status}, challenge=${hasChallenge(res)}.`,
      reproduction: compliant ? '' : 'curl -s -o /dev/null -w "%{http_code}" <endpoint> — expect 402 + challenge.',
    };
  },
};
