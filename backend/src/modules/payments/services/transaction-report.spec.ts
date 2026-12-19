import 'reflect-metadata';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { type Connection, createConnection, Schema } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Transaction, TransactionSchema } from '../schemas/transaction.schema.js';
import { PaymentsService } from './payments.service.js';

describe('admin top-up reconciliation', () => {
  let server: MongoMemoryServer;
  let db: Connection;
  let service: PaymentsService;
  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    db = await createConnection(server.getUri()).asPromise();
    const transactions = db.model(Transaction.name, TransactionSchema);
    const users = db.model('User', new Schema({ displayName: String }));
    db.model('CoinPackage', new Schema({ name: String }));
    const user = await users.create({ displayName: 'An' });
    service = new PaymentsService(transactions as never, {} as never, users as never, {} as never, {} as never);
    const base = { userId: user._id, status: 'SUCCESS', amount: 12000, totalCoin: 130,
      createdAt: new Date('2026-03-31T16:58:00Z'), paymentUrl: 'https://pay.vnpay.vn/vpcpay.html' };
    await transactions.collection.insertMany([
      { ...base, orderCode: 'April', payDate: '20260401000000' },
      { ...base, orderCode: 'Last', payDate: '20260331235959' },
      { ...base, orderCode: 'Demo', payDate: '20260331235958', paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html' },
      { ...base, orderCode: 'Legacy', paymentUrl: null, payDate: 'invalid' },
      { ...base, orderCode: 'Failed', status: 'FAILED' },
      { ...base, orderCode: 'Pending', status: 'PENDING', expiresAt: new Date('2099-01-01') },
    ]);
  }, 30000);
  afterAll(async () => { await db?.close(); await server?.stop(); });

  it('groups on payment time in Vietnam and reconciles the entire filtered set across pages', async () => {
    const query = { startDate: '2026-01-01', endDate: '2026-03-31', limit: 1, sortBy: 'reportAt' };
    const result = await service.adminGetTransactions(query);
    expect(result.meta.total).toBe(5);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).not.toHaveProperty('paymentUrl');
    expect(result.items[0].orderCode).toBe('Last');
    expect(result.stats).toMatchObject({ liveAmount: 12000, totalRevenue: 36000, totalCoinSold: 390, sandboxCount: 1,
      unknownCount: 1, missingPaidAt: 1, failedCount: 1, pendingCount: 1, successCount: 3 });
    expect(result.timeline).toEqual([{ period: '2026-03', transactions: 3, coins: 390, revenue: 36000 }]);
    const live = await service.adminGetTransactions({ ...query, environment: 'live', search: 'An' });
    expect(live.stats.totalRevenue).toBe(12000);
    const april = await service.adminGetTransactions({ startDate: '2026-04-01', endDate: '2026-04-01' });
    expect(april.items.map(t => t.orderCode)).toEqual(['April']);
  });

  it('does not count failed orders as collected money and rejects a partial period', async () => {
    const result = await service.adminGetTransactions({ search: 'Failed' });
    expect(result.stats).toMatchObject({ totalTransactions: 1, totalRevenue: 0, totalCoinSold: 0 });
    await expect(service.adminGetTransactions({ startDate: '2026-03-01' })).rejects.toThrow();
  });
});
