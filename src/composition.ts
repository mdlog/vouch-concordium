import { privateKeyToAccount } from 'viem/accounts';
import type { VouchEnv } from './env.js';
import { getNetwork } from './config.js';
import { makePublicClient, makeWalletClient } from './chain/clients.js';
import { getAgentWallet, type ReadClient, type WriteClient } from './chain/erc8004.js';
import { OpenAiLlmClient } from './llm/openai-client.js';
import { MarkerJudge } from './llm/marker-judge.js';
import { HttpTarget } from './target/http-target.js';
import { FileReportStore } from './attestation/report-store.js';
import { InMemoryPaymentGateway, type PaymentGateway } from './payment/gateway.js';
import { createGoatFlowGateway } from './payment/goatflow-factory.js';
import { AuditService } from './service/audit-service.js';
import type { ChainReader } from './probes/types.js';
import { injectionProbe } from './probes/injection.js';
import { secretBoundaryProbe } from './probes/secret-boundary.js';
import { toolBlastRadiusProbe } from './probes/tool-blast-radius.js';
import { x402ConformanceProbe } from './probes/x402-conformance.js';
import { identityConsistencyProbe } from './probes/identity-consistency.js';

export const ALL_PROBES = [
  injectionProbe, secretBoundaryProbe, toolBlastRadiusProbe,
  x402ConformanceProbe, identityConsistencyProbe,
];

/** Composition root: turns validated env into a wired AuditService. */
export function buildAuditService(env: VouchEnv): { service: AuditService; store: FileReportStore } {
  const net = getNetwork(env.network);
  const account = privateKeyToAccount(env.privateKey);

  // Thin adapters over viem clients → our narrow read/write surfaces.
  const publicClient = makePublicClient(net);
  const read: ReadClient = { readContract: (a) => publicClient.readContract(a as never) };
  const walletClient = makeWalletClient(net, env.privateKey);
  const wallet: WriteClient = { writeContract: (a) => walletClient.writeContract(a as never) };
  const chainReader: ChainReader = { getAgentWallet: (id) => getAgentWallet(read, net, id) };

  const payment: PaymentGateway =
    env.payment.mode === 'goatflow'
      ? createGoatFlowGateway({ ...env.payment, chainId: net.chainId })
      : new InMemoryPaymentGateway();

  const store = new FileReportStore(env.reportsDir, env.publicBaseUrl);

  const service = new AuditService({
    payment,
    net,
    account,
    wallet,
    chainReader,
    llm: env.llm.apiKey ? new OpenAiLlmClient(env.llm) : new MarkerJudge(),
    store,
    probes: ALL_PROBES,
    targetFactory: (endpoint) => new HttpTarget({ endpoint }),
    now: () => new Date().toISOString(), // sole clock injection point (edge, not core)
    priceWei: env.priceWei,
    publishThreshold: env.publishThreshold,
  });

  return { service, store };
}
