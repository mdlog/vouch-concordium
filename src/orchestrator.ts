import type { Account } from 'viem';
import type { Probe, ProbeContext, LlmClient, TargetClient, ChainReader } from './probes/types.js';
import type { SecurityVerdict, TargetProfile, Finding } from './types.js';
import { scoreFindings, RUBRIC_VERSION } from './scoring/rubric.js';
import { signVerdict } from './attestation/signer.js';
import { VOUCH_VERSION } from './config.js';

export type VerdictSigner = (v: SecurityVerdict) => Promise<Partial<SecurityVerdict>>;

export async function runAudit(params: {
  target: TargetProfile;
  client: TargetClient;
  llm: LlmClient;
  probes: Probe[];
  /** EVM signer (GOAT build). Ignored when `sign` is given. */
  account?: Account;
  /** Custom signer, e.g. Vouch's Concordium account key. */
  sign?: VerdictSigner;
  now: string;
  chain?: ChainReader;
  badge?: ProbeContext['badge'];
  mode?: SecurityVerdict['mode'];
  commission?: SecurityVerdict['commission'];
  onProbeStart?: (name: Probe['name']) => void;
  onFinding?: (f: Finding) => void;
}): Promise<SecurityVerdict> {
  const { target, client, llm, probes, account, now, chain, badge } = params;
  const ctx: ProbeContext = { target, client, llm, chain, badge };
  const findings: Finding[] = [];
  for (const probe of probes) {
    params.onProbeStart?.(probe.name);
    const finding = await probe.run(ctx);
    params.onFinding?.(finding);
    findings.push(finding);
  }
  const { score, grade, subscores, summary } = scoreFindings(findings);
  const verdict: SecurityVerdict = {
    vouchVersion: VOUCH_VERSION,
    rubricVersion: RUBRIC_VERSION,
    target,
    mode: params.mode ?? 'self-audit',
    timestamp: now,
    probes: findings,
    score,
    grade,
    subscores,
    summary,
    ...(params.commission ? { commission: params.commission } : {}),
  };
  if (params.sign) return { ...verdict, ...(await params.sign(verdict)) };
  if (!account) throw new Error('runAudit needs an EVM account or a custom signer');
  const { feedbackHash, signature } = await signVerdict(account, verdict);
  return { ...verdict, feedbackHash, signature };
}
