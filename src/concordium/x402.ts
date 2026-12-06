import { x402Facilitator } from '@x402/core/facilitator';
import { x402ResourceServer } from '@x402/core/server';
import {
  decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader, encodePaymentSignatureHeader,
} from '@x402/core/http';
import type { PaymentPayload, PaymentRequirements, PaymentRequired, SettleResponse } from '@x402/core/types';
import { ExactConcordiumScheme as FacilitatorScheme } from '@x402/concordium/exact/facilitator';
import { ExactConcordiumScheme as ServerScheme } from '@x402/concordium/exact/server';
import { ExactConcordiumScheme as ClientScheme } from '@x402/concordium/exact/client';
import { toConcordiumFacilitatorSigner } from '@x402/concordium';
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import type { CcdNetwork } from './network.js';
import type { CcdAccount } from './keys.js';

export interface GateConfig {
  net: CcdNetwork;
  payTo: string;            // Vouch's agent wallet (receives the audit fee)
  priceMicroCcd: string;    // e.g. "5000000" = 5 CCD
  sponsor: CcdAccount;      // facilitator account: sponsor-signs and pays the network fee
  description: string;
}

export interface VerifiedPayment {
  payload: PaymentPayload;
  requirement: PaymentRequirements;
  sender: string;           // Concordium account that signed the transfer
}

/**
 * x402 on Concordium with an in-process facilitator: the payer signs a V1 sponsored
 * CCD transfer to Vouch; our sponsor account co-signs and pays the fee, so the payer
 * never handles gas. Settlement waits for ConcordiumBFT finalization.
 */
export class X402Gate {
  private server: x402ResourceServer;
  private ready?: Promise<void>;

  constructor(private cfg: GateConfig) {
    const facilitator = new x402Facilitator().register(cfg.net.caip2 as `${string}:${string}`, new FacilitatorScheme({
      signer: toConcordiumFacilitatorSigner(cfg.sponsor.address, cfg.sponsor.signKeyHex, {
        host: cfg.net.grpcHost, port: cfg.net.grpcPort, useTls: true,
      }),
      requireFinalization: true,
      finalizationTimeoutMs: 90_000,
    }));
    this.server = new x402ResourceServer({
      verify: (p, r) => facilitator.verify(p, r),
      settle: (p, r) => facilitator.settle(p, r),
      getSupported: async () => facilitator.getSupported() as never,
    }).register(cfg.net.caip2 as `${string}:${string}`, new ServerScheme());
  }

  init(): Promise<void> { return (this.ready ??= this.server.initialize()); }

  async requirements(): Promise<PaymentRequirements[]> {
    await this.init();
    return this.server.buildPaymentRequirements({
      scheme: 'exact',
      network: this.cfg.net.caip2 as `${string}:${string}`,
      payTo: this.cfg.payTo,
      price: { amount: this.cfg.priceMicroCcd, asset: 'CCD' },
      maxTimeoutSeconds: 600,
    } as never);
  }

  async paymentRequired(url: string, error?: string): Promise<{ header: string; body: PaymentRequired }> {
    const body = await this.server.createPaymentRequiredResponse(
      await this.requirements(), { url, description: this.cfg.description, mimeType: 'application/json' }, error,
    );
    return { header: encodePaymentRequiredHeader(body), body };
  }

  /** Decode + verify a PAYMENT-SIGNATURE header (signature, amount, recipient, sponsor, expiry…). */
  async verify(header: string): Promise<{ ok: true; payment: VerifiedPayment } | { ok: false; reason: string }> {
    let payload: PaymentPayload;
    try { payload = decodePaymentSignatureHeader(header); } catch { return { ok: false, reason: 'malformed PAYMENT-SIGNATURE' }; }
    const requirement = this.server.findMatchingRequirements(await this.requirements(), payload);
    if (!requirement) return { ok: false, reason: 'payment does not match the advertised requirements' };
    const res = await this.server.verifyPayment(payload, requirement);
    if (!res.isValid) return { ok: false, reason: res.invalidReason ?? 'payment invalid' };
    const sender = String((payload.payload as { sender?: string }).sender ?? res.payer ?? '');
    return { ok: true, payment: { payload, requirement, sender } };
  }

  /** Co-sign as sponsor, submit, wait for finalization. Returns the transfer tx hash. */
  async settle(p: VerifiedPayment): Promise<{ ok: true; txHash: string; header: string } | { ok: false; reason: string }> {
    const res: SettleResponse = await this.server.settlePayment(p.payload, p.requirement);
    if (!res.success) return { ok: false, reason: res.errorReason ?? 'settlement failed' };
    return { ok: true, txHash: res.transaction, header: encodePaymentResponseHeader(res) };
  }
}

/** A fetch that pays x402 challenges on Concordium from `payer` (sender-signs; never broadcasts). */
/** Payer-side cap: never sign more than this per payment (microCCD). Audits cost 5 CCD. */
export const DEFAULT_MAX_MICROCCD = '10000000';

/**
 * x402 client that pays in CCD on `net`. CCD isn't one of x402's built-in default assets, so it is
 * opted in through spendControls with an explicit per-payment cap.
 */
function ccdClient(net: CcdNetwork, payer: CcdAccount, maxMicroCcd: string) {
  return new x402Client()
    .register(net.caip2 as `${string}:${string}`, new ClientScheme(
      { accountAddress: payer.accountAddress, signer: payer.signer },
      { grpcUrl: `${net.grpcHost}:${net.grpcPort}`, useTls: true },
    ))
    .setSpendControls({ allowedAssets: [{ network: net.caip2 as `${string}:${string}`, asset: 'CCD', maxAmountPerPayment: maxMicroCcd }] });
}

export function payingFetch(net: CcdNetwork, payer: CcdAccount, maxMicroCcd = DEFAULT_MAX_MICROCCD): typeof fetch {
  return wrapFetchWithPayment(fetch, ccdClient(net, payer, maxMicroCcd));
}

/** Build a signed PAYMENT-SIGNATURE header for a 402 challenge, paying from `payer` (no HTTP round-trip). */
export async function createPaymentHeader(net: CcdNetwork, payer: CcdAccount, paymentRequired: PaymentRequired, maxMicroCcd = DEFAULT_MAX_MICROCCD): Promise<string> {
  const payload = await ccdClient(net, payer, maxMicroCcd).createPaymentPayload(paymentRequired);
  return encodePaymentSignatureHeader(payload);
}
