import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection, Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { PaymentsService } from '../src/modules/payments/services/payments.service.js';
import { TransactionSchema, type TransactionDocument } from '../src/modules/payments/schemas/transaction.schema.js';
import { CoinPackageSchema, type CoinPackageDocument } from '../src/modules/coin-packages/schemas/coin-package.schema.js';
import { WalletService } from '../src/modules/wallet/services/wallet.service.js';
import { WalletSchema, type WalletDocument } from '../src/modules/wallet/schemas/wallet.schema.js';
import { createVnpaySignature } from '../src/modules/payments/utils/vnpay.util.js';
import { QueryMyTransactionsDto } from '../src/modules/payments/dto/query-my-transactions.dto.js';

const secret = 'test-secret';
const user = String(new Types.ObjectId());
const gateway = vi.fn();
async function server(uri: string) {
  const db = await createConnection(uri).asPromise();
  db.model('Transaction', TransactionSchema);
  db.model('Wallet', WalletSchema);
  db.model('CoinPackage', CoinPackageSchema);
  const orders = db.model<TransactionDocument>('Transaction');
  const wallets = db.model<WalletDocument>('Wallet');
  const packages = db.model<CoinPackageDocument>('CoinPackage');
  await Promise.all([orders.init(), wallets.init(), packages.init()]);
  const wallet = new WalletService(wallets, {} as never);
  const config = new ConfigService({ VNPAY_TMN_CODE: 'TEST', VNPAY_HASH_SECRET: secret });
  const service = new PaymentsService(orders, packages, {} as never, wallet, config);
  return { db, service, orders, wallets, packages, wallet };
}

describe('resume an existing VNPay order', () => {
  let mongo: MongoMemoryReplSet;
  let a: Awaited<ReturnType<typeof server>>;
  let b: typeof a;
  let packageId: string;
  let order: Awaited<ReturnType<PaymentsService['createVnpayPayment']>>;
  beforeAll(async () => {
    vi.stubGlobal('fetch', gateway);
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.2.6' } });
    a = await server(mongo.getUri('resume'));
    b = await server(mongo.getUri('resume'));
    const pkg = await a.packages.create({ name: 'Gói thử', price: 20000, coinAmount: 100, totalCoin: 100 });
    packageId = String(pkg._id);
  }, 60000);
  afterAll(async () => {
    vi.unstubAllGlobals();
    await a?.db.close();
    await b?.db.close();
    await mongo?.stop();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    gateway.mockReset();
    await a.orders.deleteMany({});
    await a.wallets.deleteMany({});
    order = await a.service.createVnpayPayment(user, { packageId }, '127.0.0.1');
  });
  function reply(status: string, amount = 2000000, responseCode = '00') {
    const data = {
      vnp_ResponseId: '123', vnp_Command: 'querydr', vnp_ResponseCode: responseCode,
      vnp_Message: 'OK', vnp_TmnCode: 'TEST', vnp_TxnRef: order.orderCode,
      vnp_Amount: amount, vnp_BankCode: 'NCB', vnp_PayDate: '', vnp_TransactionNo: '123',
      vnp_TransactionType: '01', vnp_TransactionStatus: status, vnp_OrderInfo: 'test',
      vnp_PromotionCode: '', vnp_PromotionAmount: '',
    };
    const vnp_SecureHash = createHmac('sha512', secret).update(Object.values(data).join('|')).digest('hex');
    return Response.json({ ...data, vnp_SecureHash });
  }
  function callback() {
    const data = { vnp_TxnRef: order.orderCode, vnp_Amount: '2000000', vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00', vnp_TmnCode: 'TEST' };
    return { ...data, vnp_SecureHash: createVnpaySignature(data, secret) };
  }
  const resume = () => a.service.resumePayment(user, order.orderCode);
  const expireLink = () => vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 901000);

  it('allows only the owner and returns the unchanged URL without extending or duplicating', async () => {
    await expect(a.service.resumePayment(String(new Types.ObjectId()), order.orderCode)).rejects.toThrow();
    expect(gateway).not.toHaveBeenCalled();
    const history = await a.service.getMyTransactions(user, new QueryMyTransactionsDto());
    expect(history.items[0].expiresAt).toBeInstanceOf(Date);
    expect(JSON.stringify(history)).not.toContain('SecureHash');
    gateway.mockImplementation(() => reply('01'));
    for (const result of await Promise.all([resume(), resume()])) {
      expect(result).toEqual({ state: 'RESUME', paymentUrl: order.paymentUrl });
    }
    expect(await a.orders.countDocuments()).toBe(1);
    expect(gateway).not.toHaveBeenCalled();
  });
  it('reopens the original unexpired link without depending on QueryDR availability', async () => {
    gateway.mockRejectedValue(new Error('VNPay unavailable'));
    expect(await resume()).toEqual({ state: 'RESUME', paymentUrl: order.paymentUrl });
    expect(gateway).not.toHaveBeenCalled();
    expect((await a.orders.findOne())?.status).toBe('PENDING');
    expect(await a.wallets.countDocuments()).toBe(0);
  });
  it('does not reopen an expired link for ambiguous, invalid, or unavailable responses', async () => {
    expireLink();
    gateway.mockResolvedValueOnce(reply('07')).mockResolvedValueOnce(reply('00', 1))
      .mockResolvedValueOnce(Response.json({ vnp_SecureHash: 'bad' })).mockRejectedValueOnce(new Error());
    for (let i = 0; i < 4; i++) expect(await resume()).toEqual({ state: 'VERIFYING' });
    expect(await a.wallets.countDocuments()).toBe(0);
  });
  it('refuses missing and substituted links', async () => {
    await a.orders.updateOne({}, { paymentUrl: order.paymentUrl.replace('sandbox.vnpayment.vn', 'invalid.example') });
    expect(await resume()).toEqual({ state: 'UNAVAILABLE' });
    await a.orders.updateOne({}, { $unset: { paymentUrl: 1, expiresAt: 1 } });
    expect(await resume()).toEqual({ state: 'UNAVAILABLE' });
    expect(gateway).not.toHaveBeenCalled();
  });
  it('rechecks the order when IPN arrives during QueryDR', async () => {
    expireLink();
    gateway.mockImplementation(async () => {
      await b.service.handleVnpayIpn(callback());
      return reply('01');
    });
    expect(await resume()).toEqual({ state: 'SUCCESS' });
  });
  it('credits once across QueryDR, Return and IPN on two servers', async () => {
    expireLink();
    gateway.mockImplementation(() => reply('00'));
    await Promise.all([resume(), b.service.handleVnpayIpn(callback()), a.service.handleVnpayReturn(callback())]);
    expect(await resume()).toEqual({ state: 'SUCCESS' });
    expect((await a.wallets.findOne())?.balance).toBe(100);
  });
  it('rolls back both writes and accepts a retry after wallet failure', async () => {
    expireLink();
    gateway.mockImplementation(() => reply('00'));
    vi.spyOn(a.wallet, 'creditFromPayment').mockRejectedValueOnce(new Error('wallet'));
    await expect(resume()).rejects.toThrow('wallet');
    expect((await a.orders.findOne())?.status).toBe('PENDING');
    expect(await resume()).toEqual({ state: 'SUCCESS' });
    expect((await a.wallets.findOne())?.balance).toBe(100);
  });
  it('does not reopen a confirmed failure', async () => {
    expireLink();
    gateway.mockResolvedValueOnce(reply('02'));
    expect(await resume()).toEqual({ state: 'FAILED' });
    expect(await resume()).toEqual({ state: 'FAILED' });
    expect(gateway).toHaveBeenCalledTimes(1);
  });
  it('does not reopen an unexpired order already confirmed by IPN', async () => {
    await b.service.handleVnpayIpn(callback());
    expect(await resume()).toEqual({ state: 'SUCCESS' });
    expect(gateway).not.toHaveBeenCalled();
    expect((await a.wallets.findOne())?.balance).toBe(100);
  });
  it('rejects an altered signed link even while unexpired', async () => {
    await a.orders.updateOne({}, { paymentUrl: order.paymentUrl.replace('vnp_Amount=2000000', 'vnp_Amount=100') });
    expect(await resume()).toEqual({ state: 'UNAVAILABLE' });
    expect(gateway).not.toHaveBeenCalled();
  });
  it('blocks expired links and accepts late IPN even for a legacy local expiry', async () => {
    gateway.mockResolvedValueOnce(reply('01'));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 901000);
    try {
      const history = await a.service.getMyTransactions(user, new QueryMyTransactionsDto());
      expect(history.items[0].linkExpired).toBe(true);
      expect(await resume()).toEqual({ state: 'EXPIRED' });
    } finally {
      clock.mockRestore();
    }
    expect((await b.service.handleVnpayIpn(callback())).RspCode).toBe('00');
    expect((await a.wallets.findOne())?.balance).toBe(100);
  });
});
