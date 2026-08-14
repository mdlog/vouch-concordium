/** Payment abstraction: the AuditService depends on this, not on any SDK. */
export interface PaymentGateway {
  createInvoice(p: {
    dappOrderId: string;
    amountWei: string;
    fromAddress: `0x${string}`;
  }): Promise<{ orderId: string; challenge: unknown }>;
  isPaid(orderId: string): Promise<boolean>;
}

/** Narrow surface of goatflow-sdk-server's GoatFlowClient that we use. */
export interface GoatFlowLike {
  createOrder(p: {
    dappOrderId: string;
    chainId: number;
    tokenSymbol: string;
    tokenContract: string;
    fromAddress: string;
    amountWei: string;
  }): Promise<{ orderId: string }>;
  getOrderStatus(orderId: string): Promise<{ status: string }>;
}

/** Production gateway backed by GOAT Flow (x402 on GOAT). */
export class GoatFlowPaymentGateway implements PaymentGateway {
  constructor(
    private client: GoatFlowLike,
    private cfg: { chainId: number; tokenSymbol: string; tokenContract: string },
  ) {}

  async createInvoice(p: { dappOrderId: string; amountWei: string; fromAddress: `0x${string}` }) {
    const order = await this.client.createOrder({
      dappOrderId: p.dappOrderId,
      chainId: this.cfg.chainId,
      tokenSymbol: this.cfg.tokenSymbol,
      tokenContract: this.cfg.tokenContract,
      fromAddress: p.fromAddress,
      amountWei: p.amountWei,
    });
    return { orderId: order.orderId, challenge: order };
  }

  async isPaid(orderId: string): Promise<boolean> {
    const proof = await this.client.getOrderStatus(orderId);
    return proof.status === 'PAYMENT_CONFIRMED';
  }
}

/** Dev/test gateway: deterministic order ids, explicit markPaid(). */
export class InMemoryPaymentGateway implements PaymentGateway {
  private paid = new Set<string>();
  private seq = 0;
  async createInvoice(p: { dappOrderId: string; amountWei: string; fromAddress: `0x${string}` }) {
    const orderId = `mem-${p.dappOrderId}-${++this.seq}`;
    return { orderId, challenge: { orderId, amountWei: p.amountWei, payTo: p.fromAddress } };
  }
  async isPaid(orderId: string): Promise<boolean> {
    return this.paid.has(orderId);
  }
  markPaid(orderId: string): void {
    this.paid.add(orderId);
  }
}
