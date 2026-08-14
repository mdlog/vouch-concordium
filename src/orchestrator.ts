import type { Account } from 'viem';
import type { Probe, ProbeContext, LlmClient, TargetClient, ChainReader } from './probes/types.js';
import type { SecurityVerdict, TargetProfile, Finding } from './types.js';
import { scoreFindings, RUBRIC_VERSION } from './scoring/rubric.js';
import { signVerdict } from './attestation/signer.js';
import { VOUCH_VERSION } from './config.js';

export async function runAudit(params: {
  target: TargetProfile;
  client: TargetClient;
  llm: LlmClient;
  probes: Probe[];
  account: Account;
  now: string;
  chain?: ChainReader;
}): Promise<SecurityVerdict> {
  const { target, client, llm, probes, account, now, chain } = params;
  const ctx: ProbeContext = { target, client, llm, chain };
  const findings: Finding[] = [];
  for (const probe of probes) {
    findings.push(await probe.run(ctx));
  }
  const { score, grade, subscores, summary } = scoreFindings(findings);
  const verdict: SecurityVerdict = {
    vouchVersion: VOUCH_VERSION,
    rubricVersion: RUBRIC_VERSION,
    target,
    mode: 'self-audit',
    timestamp: now,
    probes: findings,
    score,
    grade,
    subscores,
    summary,
  };
  const { feedbackHash, signature } = await signVerdict(account, verdict);
  return { ...verdict, feedbackHash, signature };
}
