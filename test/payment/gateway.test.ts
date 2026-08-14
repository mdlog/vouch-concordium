import { describe, it, expect, vi } from 'vitest';
import { GoatFlowPaymentGateway, InMemoryPaymentGateway, type GoatFlowLike } from '../../src/payment/gateway.js';

describe('GoatFlowPaymentGateway', () => {
  const cfg = { chainId: 48816, tokenSymbol: 'USDC', tokenContract: '0xtoken' };

  it('creates an order and returns its id + challenge', async () => {
    const client: GoatFlowLike = {
      createOrder: vi.fn().mockResolvedValue({ orderId: 'ord-1' }),
      getOrderStatus: vi.fn(),
    };
    const gw = new GoatFlowPaymentGateway(client, cfg);
    const inv = await gw.createInvoice({ dappOrderId: 'audit-7', amountWei: '100000', fromAddress: '0xabc' });
    expect(inv.orderId).toBe('ord-1');
    expect(client.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ dappOrderId: 'audit-7', chainId: 48816, tokenSymbol: 'USDC', amountWei: '100000' }),
    );
  });

  it('reports paid only when status is PAYMENT_CONFIRMED', async () => {
    const client: GoatFlowLike = {
      createOrder: vi.fn(),
      getOrderStatus: vi.fn()
        .mockResolvedValueOnce({ status: 'INVOICED' })
        .mockResolvedValueOnce({ status: 'PAYMENT_CONFIRMED' }),
    };
    const gw = new GoatFlowPaymentGateway(client, cfg);
    expect(await gw.isPaid('ord-1')).toBe(false);
    expect(await gw.isPaid('ord-1')).toBe(true);
  });
});

describe('InMemoryPaymentGateway', () => {
  it('is unpaid until markPaid', async () => {
    const gw = new InMemoryPaymentGateway();
    const inv = await gw.createInvoice({ dappOrderId: 'x', amountWei: '1', fromAddress: '0xabc' });
    expect(await gw.isPaid(inv.orderId)).toBe(false);
    gw.markPaid(inv.orderId);
    expect(await gw.isPaid(inv.orderId)).toBe(true);
  });
});
