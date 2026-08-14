import type { SecurityVerdict } from '../types.js';
import type { NetworkConfig } from '../config.js';
import type { ReportStore } from './report-store.js';
import { writeFeedback, type WriteClient } from '../chain/erc8004.js';

export interface AttestationResult {
  verdict: SecurityVerdict;          // with reportURI (+ attestationTx if published)
  published: boolean;
  attestationTx?: `0x${string}`;
}

export interface AttestDeps {
  store: ReportStore;
  wallet: WriteClient;
  net: NetworkConfig;
  /** Minimum score for a public on-chain badge; below it, the report stays private. */
  publishThreshold?: number;
}

/**
 * Stores the report, then — only if the verdict passes the publish threshold —
 * writes it on-chain via ERC-8004 giveFeedback. Failing verdicts return a
 * private report (no on-chain write), matching the pentest → fix → re-test model.
 */
export async function attest(deps: AttestDeps, signed: SecurityVerdict): Promise<AttestationResult> {
  if (!signed.feedbackHash || !signed.signature) {
    throw new Error('attest requires a signed verdict (feedbackHash + signature)');
  }
  const feedbackHash = signed.feedbackHash;
  const threshold = deps.publishThreshold ?? 75;
  const reportURI = await deps.store.save(signed);
  const verdict: SecurityVerdict = { ...signed, reportURI };

  if (verdict.score < threshold) {
    return { verdict, published: false };
  }

  const attestationTx = await writeFeedback(deps.wallet, deps.net, {
    agentId: BigInt(verdict.target.agentId),
    score: verdict.score,
    tag1: 'security',
    tag2: `vouch:${verdict.rubricVersion}`,
    endpoint: verdict.target.endpoint,
    feedbackURI: reportURI,
    feedbackHash,
  });
  return { verdict: { ...verdict, attestationTx }, published: true, attestationTx };
}
