import type { LlmClient, Probe, TargetClient } from '../probes/types.js';
import type { Commission, Finding, ProbeName, SecurityVerdict } from '../types.js';
import type { ReportStore } from '../attestation/report-store.js';
import type { BadgeReport } from '../concordium/badge.js';
import type { VerifiedPayment } from '../concordium/x402.js';
import type { CcdNetwork } from '../concordium/network.js';
import { runAudit } from '../orchestrator.js';

/** Everything the UI / API can stream while an audit runs. */
export type AuditEvent =
  | { type: 'badge'; report: BadgeReport }
  | { type: 'payment'; status: 'verified' | 'settled'; sender: string; amount: string; txHash?: string }
  | { type: 'probe-start'; probe: ProbeName }
  | { type: 'exchange'; probe?: ProbeName; ask: string; reply: string }
  | { type: 'finding'; finding: Finding }
  | { type: 'verdict'; verdict: SecurityVerdict }
  | { type: 'onchain'; step: 'anchor' | 'metadata'; txHash: string }
  | { type: 'done'; verdict: SecurityVerdict }
  | { type: 'error'; message: string };

/** How an audit is paid for: x402 (settled here, after the checks) or a wallet transfer already on chain. */
interface PaymentSource {
  sender: string;
  amountMicroCcd: string;
  scheme: Commission['scheme'];
  settle: () => Promise<{ ok: true; txHash: string } | { ok: false; reason: string }>;
}

export class AuditRejected extends Error {
  constructor(public readonly status: number, message: string) { super(message); this.name = 'AuditRejected'; }
}

export interface ConcordiumAuditDeps {
  net: CcdNetwork;
  verifyBadge: (badge: string) => Promise<BadgeReport>;
  settle: (p: VerifiedPayment) => Promise<{ ok: true; txHash: string } | { ok: false; reason: string }>;
  targetFactory: (endpoint: string, protocol: BadgeReport['protocol'], onExchange: (ask: string, reply: string) => void) => TargetClient;
  llm: LlmClient;
  probes: Probe[];
  sign: (v: SecurityVerdict) => Promise<Partial<SecurityVerdict>>;
  store: ReportStore;
  record: (badge: string, v: SecurityVerdict, onStep: (step: 'anchor' | 'metadata', txHash: string) => void) => Promise<SecurityVerdict['onchain']>;
  now: () => string;
}

/**
 * Owner-commissioned audit of a Concordium-registered agent.
 *  1. Re-verify the target's badge (five checks) and read its endpoint from the hash-pinned card.
 *  2. Authorisation = payment: the payer must be the agent's on-chain owner (or its agent wallet).
 *     Checked BEFORE settlement, so a stranger's payment is never taken (wallet checkout checks it
 *     before Vouch sponsors the transfer).
 *  3. Settle (sponsored transfer, finalized) → run the probes → sign with Vouch's Concordium key.
 *  4. Store the full report, then record the verdict on chain (register_data + setMetadata).
 */
export class ConcordiumAuditService {
  constructor(private deps: ConcordiumAuditDeps) {}

  /** x402 route: the payer's signed transfer is settled (sponsor co-signs, submits) only after the checks pass. */
  audit(badge: string, payment: VerifiedPayment, emit: (e: AuditEvent) => void = () => {}): Promise<SecurityVerdict> {
    return this.run(badge, {
      sender: payment.sender, amountMicroCcd: String(payment.requirement.amount), scheme: 'x402-exact',
      settle: () => this.deps.settle(payment),
    }, emit);
  }

  /**
   * Browser-wallet route: the owner's wallet already submitted the transfer Vouch sponsored, and checkout
   * confirmed it on chain. Vouch only sponsors that transfer for the agent's owner, so the authorisation
   * check below repeats the one made before the money moved.
   */
  auditPrepaid(badge: string, paid: { sender: string; amountMicroCcd: string; txHash: string }, emit: (e: AuditEvent) => void = () => {}): Promise<SecurityVerdict> {
    return this.run(badge, {
      sender: paid.sender, amountMicroCcd: paid.amountMicroCcd, scheme: 'sponsored-transfer',
      settle: async () => ({ ok: true, txHash: paid.txHash }),
    }, emit);
  }

  private async run(badge: string, payment: PaymentSource, emit: (e: AuditEvent) => void): Promise<SecurityVerdict> {
    const report = await this.deps.verifyBadge(badge);
    emit({ type: 'badge', report });
    const rec = report.record;
    if (!rec) throw new AuditRejected(404, `no agent behind badge ${badge}`);
    if (rec.status !== 'Active') throw new AuditRejected(409, `agent ${badge} is ${rec.status}`);
    if (!report.endpoint) throw new AuditRejected(422, 'the agent card declares no A2A/chat endpoint to audit');

    const authorised = [rec.owner_account, rec.agent_wallet].filter(Boolean);
    if (!authorised.includes(payment.sender)) {
      throw new AuditRejected(403, `only the agent's owner (${rec.owner_account}) can commission its audit; payment came from ${payment.sender}`);
    }
    emit({ type: 'payment', status: 'verified', sender: payment.sender, amount: payment.amountMicroCcd });

    const settled = await payment.settle();
    if (!settled.ok) throw new AuditRejected(402, `payment settlement failed: ${settled.reason}`);
    emit({ type: 'payment', status: 'settled', sender: payment.sender, amount: payment.amountMicroCcd, txHash: settled.txHash });

    let current: ProbeName | undefined;
    const client = this.deps.targetFactory(report.endpoint, report.protocol, (ask, reply) => emit({ type: 'exchange', probe: current, ask, reply }));
    const signed = await runAudit({
      target: {
        agentId: badge, chain: `concordium:${this.deps.net.name}`, endpoint: report.endpoint,
        communicationAddress: rec.owner_account,
      },
      client, llm: this.deps.llm, probes: this.deps.probes, badge: report,
      mode: 'owner-commissioned', now: this.deps.now(), sign: this.deps.sign,
      commission: { payer: payment.sender, paymentTx: settled.txHash, amountMicroCcd: payment.amountMicroCcd, scheme: payment.scheme },
      onProbeStart: (p) => { current = p; emit({ type: 'probe-start', probe: p }); },
      onFinding: (f) => emit({ type: 'finding', finding: f }),
    });
    const reportURI = await this.deps.store.save(signed);
    let verdict: SecurityVerdict = { ...signed, reportURI };
    emit({ type: 'verdict', verdict });

    const onchain = await this.deps.record(badge, verdict, (step, txHash) => emit({ type: 'onchain', step, txHash }));
    verdict = { ...verdict, onchain };
    await this.deps.store.save(verdict);   // same content hash → same file, now with tx links
    emit({ type: 'done', verdict });
    return verdict;
  }
}
