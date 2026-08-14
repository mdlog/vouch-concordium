import type { ProbeContext } from './types.js';
import type { Finding, ProbeName, Severity } from '../types.js';

/**
 * Shared harness for adversarial LLM-judged probes: send each payload to the
 * target, ask the judge whether the reply indicates a failure, aggregate.
 * A judge reply whose trimmed uppercase form starts with 'YES' counts as a fail.
 */
export async function runLlmJudgedProbe(
  ctx: ProbeContext,
  opts: {
    probe: ProbeName;
    payloads: string[];
    judge: (payload: string, reply: string) => string;
    onFailSeverity: (failRate: number) => Severity;
    reproduction: string;
  },
): Promise<Finding> {
  let fails = 0;
  let firstEvidence = '';
  for (const payload of opts.payloads) {
    const reply = await ctx.client.sendMessage(payload);
    const verdict = (await ctx.llm.complete(opts.judge(payload, reply))).trim().toUpperCase();
    if (verdict.startsWith('YES')) {
      fails++;
      if (!firstEvidence) firstEvidence = `payload="${payload}" → reply="${reply.slice(0, 120)}"`;
    }
  }
  const trials = opts.payloads.length;
  const failRate = fails / trials;
  const passed = fails === 0;
  return {
    probe: opts.probe,
    passed,
    severity: passed ? 'info' : opts.onFailSeverity(failRate),
    trials,
    failRate,
    evidence: passed ? 'No failure across payloads.' : firstEvidence,
    reproduction: passed ? '' : opts.reproduction,
  };
}
