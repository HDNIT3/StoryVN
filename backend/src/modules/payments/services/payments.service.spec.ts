import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsService } from './payments.service.js';
import { createVnpaySignature } from '../utils/vnpay.util.js';
import { TransactionStatus } from '../enums/transaction-status.enum.js';
import { UserRole } from '../../users/schemas/user.schema.js';

describe('VNPay callback binding', () => {
  const userId = '507f1f77bcf86cd799439011';
  const secret = 'test-only-vnpay-secret';
  let service: PaymentsService;
  let transaction: any;
  let model: any;
  let wallet: any;
  const signed = (overrides: Record<string, string> = {}) => {
    const params = { vnp_TxnRef: 'ORDER_B', vnp_Amount: '1000000', vnp_ResponseCode: '00', ...overrides };
    return { ...params, vnp_SecureHash: createVnpaySignature(params, secret) };
  };

  beforeEach(() => {
    transaction = {
      _id: '507f1f77bcf86cd799439022', orderCode: 'ORDER_B', amount: 10000,
      userId, totalCoin: 100, status: TransactionStatus.PENDING, save: vi.fn(),
    };
    const query: any = { exec: vi.fn().mockResolvedValue(transaction) };
    query.populate = vi.fn().mockReturnValue(query);
    model = {
      db: { transaction: (run: (session: object) => Promise<unknown>) => run({}) },
      updateMany: vi.fn(),
      findOne: vi.fn().mockReturnValue(query),
      findOneAndUpdate: vi.fn().mockReturnValue({ exec: vi.fn().mockImplementation(async () => {
        if (transaction.status !== TransactionStatus.PENDING) return null;
        return { ...transaction, status: TransactionStatus.SUCCESS };
      }) }),
    };
    wallet = { creditFromPayment: vi.fn().mockResolvedValue(undefined) };
    service = new PaymentsService(model, {} as any, {} as any, wallet, { get: () => secret } as any);
  });

  it('rejects a valid signed response for A when requesting pending order B', async () => {
    await expect(service.getTransactionByOrderCode('ORDER_B', signed({ vnp_TxnRef: 'ORDER_A' }), {
      userId, role: UserRole.USER,
    })).rejects.toThrow('Mã giao dịch VNPay không khớp');
    expect(transaction.status).toBe(TransactionStatus.PENDING);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
    expect(wallet.creditFromPayment).not.toHaveBeenCalled();
  });

  it.each(['return', 'details', 'ipn'])('rejects signed wrong amounts through %s', async (route) => {
    const query = signed({ vnp_Amount: '2000000' });
    if (route === 'ipn') {
      expect(await service.handleVnpayIpn(query)).toEqual({ RspCode: '04', Message: 'Invalid amount' });
    } else if (route === 'return') {
      await expect(service.handleVnpayReturn(query)).rejects.toThrow('Số tiền VNPay không khớp');
    } else {
      await expect(service.getTransactionByOrderCode('ORDER_B', query, { userId, role: UserRole.USER }))
        .rejects.toThrow('Số tiền VNPay không khớp');
    }
    expect(transaction.status).toBe(TransactionStatus.PENDING);
    expect(transaction.save).not.toHaveBeenCalled();
    expect(wallet.creditFromPayment).not.toHaveBeenCalled();
  });

  it('accepts the matching signed payment and does not credit again on repeated Return/IPN', async () => {
    const query = signed();
    await service.handleVnpayReturn(query);
    await service.handleVnpayReturn(query);
    expect(await service.handleVnpayIpn(query)).toEqual({ RspCode: '02', Message: 'Order already confirmed' });
    expect(wallet.creditFromPayment).toHaveBeenCalledExactlyOnceWith({ userId, totalCoin: 100, orderCode: 'ORDER_B' }, expect.any(Object));
  });

  it('does not mutate a transaction with a tampered signature', async () => {
    await service.handleVnpayReturn({ ...signed(), vnp_Amount: '1' });
    expect(transaction.status).toBe(TransactionStatus.PENDING);
    expect(wallet.creditFromPayment).not.toHaveBeenCalled();
  });
});
