import { expect, it } from 'vitest';
import { sortObject } from './vnpay.util.js';

it('preserves the ASCII key order and URL encoding of VNPAY signing parameters', () => {
  const sorted = sortObject({
    vnp_TxnRef: 'ABC 01',
    vnp_OrderInfo: 'Nạp xu',
    vnp_Amount: 10000,
    vnp_BankCode: '',
    vnp_TmnCode: 'TEST',
    vnp_TransactionNo: '001',
  });
  expect(Object.keys(sorted)).toEqual([
    'vnp_Amount', 'vnp_OrderInfo', 'vnp_TmnCode', 'vnp_TransactionNo', 'vnp_TxnRef',
  ]);
  expect(sorted.vnp_OrderInfo).toBe('N%E1%BA%A1p+xu');
  expect(sorted.vnp_TxnRef).toBe('ABC+01');
});
