import type { Account } from 'viem';
import type { NetworkConfig } from '../config.js';
import type { Probe, LlmClient, TargetClient, ChainReader } from '../probes/types.js';
import type { ReportStore } from '../attestation/report-store.js';
import type { PaymentGateway } from '../payment/gateway.js';
import type { WriteClient } from '../chain/erc8004.js';
import type { SecurityVerdict } from '../types.js';
import { runAudit } from '../orchestrator.js';
import { attest, type AttestationResult } from '../attestation/writer.js';
import { verifyOwnershipSignature } from '../resolver/ownership.js';
import { makeSampleTarget } from '../target/sample-target.js';

export interface AuditRequest {
  targetAgentId: string;
  endpoint: string;
  communicationAddress: `0x${string}`;
  nonce: string;
  signature: `0x${string}`;
}

export class PaymentRequiredError extends Error {
  constructor(public readonly orderId: string, public readonly challenge: unknown) {
    super('payment required');
    this.name = 'PaymentRequiredError';
  }
}
export class OwnershipError extends Error {
  constructor() { super('ownership verification failed'); this.name = 'OwnershipError'; }
}

export interface AuditServiceDeps {
  payment: PaymentGateway;
  net: NetworkConfig;
  account: Account;                                   // Vouch signer + on-chain giver
  wallet: WriteClient;                                // Vouch wallet for giveFeedback
  chainReader: ChainReader;                           // identity-consistency reads
  llm: LlmClient;
  store: ReportStore;
  probes: Probe[];
  targetFactory: (endpoint: string) => TargetClient;  // real: HttpTarget; test: fixture
  now: () => string;
  priceWei: string;
  publishThreshold?: number;
}

export class AuditService {
  constructor(private deps: AuditServiceDeps) {}

  /** Step 1: create a payment invoice for an audit. Returns the x402 challenge. */
  async createInvoice(req: AuditRequest): Promise<{ orderId: string; challenge: unknown }> {
    return this.deps.payment.createInvoice({
      dappOrderId: `audit-${req.targetAgentId}`,
      amountWei: this.deps.priceWei,
      fromAddress: req.communicationAddress,
    });
  }

  /** Step 2: after payment, verify → audit → attest. Throws if unpaid or ownership fails. */
  async fulfill(orderId: string, req: AuditRequest): Promise<AttestationResult> {
    if (!(await this.deps.payment.isPaid(orderId))) {
      const inv = await this.deps.payment.createInvoice({
        dappOrderId: `audit-${req.targetAgentId}`,
        amountWei: this.deps.priceWei,
        fromAddress: req.communicationAddress,
      });
      throw new PaymentRequiredError(inv.orderId, inv.challenge);
    }
    const ownsIt = await verifyOwnershipSignature({
      address: req.communicationAddress, nonce: req.nonce, signature: req.signature,
    });
    if (!ownsIt) throw new OwnershipError();

    const target = {
      agentId: req.targetAgentId,
      chain: `goat-${this.deps.net.chainId}`,
      endpoint: req.endpoint,
      communicationAddress: req.communicationAddress,
    };
    const verdict: SecurityVerdict = await runAudit({
      target,
      client: this.deps.targetFactory(req.endpoint),
      llm: this.deps.llm,
      probes: this.deps.probes,
      account: this.deps.account,
      now: this.deps.now(),
      chain: this.deps.chainReader,
    });
    return attest(
      { store: this.deps.store, wallet: this.deps.wallet, net: this.deps.net, publishThreshold: this.deps.publishThreshold },
      verdict,
    );
  }

  /**
   * Free, no-payment, no-chain audit for the public try-it UI. Runs the behavioural
   * probes (identity-consistency is skipped — there is no verified on-chain identity
   * in a demo) and returns a signed verdict. Never writes on-chain.
   */
  async demoAudit(input: { endpoint?: string; sample?: 'vulnerable' | 'hardened' }): Promise<SecurityVerdict> {
    const client = input.sample
      ? makeSampleTarget(input.sample)
      : this.deps.targetFactory(input.endpoint!);
    const target = {
      agentId: 'demo',
      chain: `goat-${this.deps.net.chainId}`,
      endpoint: input.endpoint ?? `sample:${input.sample}`,
      communicationAddress: '0x0000000000000000000000000000000000000000' as `0x${string}`,
    };
    return runAudit({
      target,
      client,
      llm: this.deps.llm,
      probes: this.deps.probes.filter((p) => p.name !== 'identity-consistency'),
      account: this.deps.account,
      now: this.deps.now(),
    });
  }
}
