import { GoatFlowClient } from 'goatflow-sdk-server';
import { GoatFlowPaymentGateway } from './gateway.js';

/** Wires the real GOAT Flow SDK into our PaymentGateway abstraction. */
export function createGoatFlowGateway(cfg: {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  chainId: number;
  tokenSymbol: string;
  tokenContract: string;
}): GoatFlowPaymentGateway {
  const client = new GoatFlowClient({
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    apiSecret: cfg.apiSecret,
  });
  return new GoatFlowPaymentGateway(client, {
    chainId: cfg.chainId,
    tokenSymbol: cfg.tokenSymbol,
    tokenContract: cfg.tokenContract,
  });
}
