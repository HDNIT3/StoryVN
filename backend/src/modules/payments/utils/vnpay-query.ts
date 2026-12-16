import { createHmac, randomUUID } from 'node:crypto';
import { formatVnpayDate, verifyVnpaySignature } from './vnpay.util.js';

export const sandboxPaymentUrl = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';

interface Order {
  orderCode: string;
  amount: number;
  paymentUrl?: string;
  expiresAt?: Date;
}

interface Gateway {
  merchant: string;
  secret: string;
  paymentUrl: string;
  serverIp: string;
}

export function originalParams(order: Order, gateway: Gateway) {
  if (!order.paymentUrl || !order.expiresAt || !URL.canParse(order.paymentUrl)) return;
  const url = new URL(order.paymentUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      url.origin + url.pathname !== gateway.paymentUrl) return;
  const params = Object.fromEntries(url.searchParams);
  if (Object.keys(params).length !== url.searchParams.size ||
      params.vnp_Command !== 'pay' || params.vnp_TmnCode !== gateway.merchant ||
      params.vnp_TxnRef !== order.orderCode || Number(params.vnp_Amount) !== order.amount * 100 ||
      params.vnp_ExpireDate !== formatVnpayDate(order.expiresAt) ||
      !verifyVnpaySignature(params, gateway.secret)) return;
  return params;
}

function checksum(fields: unknown[], secret: string) {
  return createHmac('sha512', secret).update(fields.join('|')).digest('hex');
}

export async function queryPayment(order: Order, gateway: Gateway) {
  const params = originalParams(order, gateway);
  if (!params) return { state: 'UNAVAILABLE' } as const;
  const request = {
    vnp_RequestId: randomUUID().replaceAll('-', ''),
    vnp_Version: '2.1.0',
    vnp_Command: 'querydr',
    vnp_TmnCode: gateway.merchant,
    vnp_TxnRef: order.orderCode,
    vnp_TransactionDate: params.vnp_CreateDate,
    vnp_CreateDate: formatVnpayDate(),
    vnp_IpAddr: gateway.serverIp,
    vnp_OrderInfo: 'Truy van don ' + order.orderCode,
  };
  const verifying = { state: 'VERIFYING' } as const;
  try {
    const endpoint = new URL('/merchant_webapi/api/transaction', gateway.paymentUrl);
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...request, vnp_SecureHash: checksum(Object.values(request), gateway.secret),
      }),
    });
    if (!response.ok) return verifying;
    const data = await response.json() as Record<string, string>;
    const signature = checksum([
      data.vnp_ResponseId, data.vnp_Command, data.vnp_ResponseCode, data.vnp_Message,
      data.vnp_TmnCode, data.vnp_TxnRef, data.vnp_Amount, data.vnp_BankCode,
      data.vnp_PayDate, data.vnp_TransactionNo, data.vnp_TransactionType,
      data.vnp_TransactionStatus, data.vnp_OrderInfo, data.vnp_PromotionCode,
      data.vnp_PromotionAmount,
    ], gateway.secret);
    if (data.vnp_SecureHash?.toLowerCase() !== signature ||
        data.vnp_Command !== request.vnp_Command || data.vnp_TmnCode !== gateway.merchant ||
        data.vnp_TxnRef !== order.orderCode) {
      return verifying;
    }
    if (data.vnp_ResponseCode === '91') return { state: 'OPEN' } as const;
    if (data.vnp_ResponseCode !== '00' ||
        Number(data.vnp_Amount) !== order.amount * 100 || data.vnp_TransactionType !== '01') return verifying;
    if (data.vnp_TransactionStatus === '00') return { state: 'PAID', data } as const;
    if (data.vnp_TransactionStatus === '01') return { state: 'OPEN' } as const;
    if (data.vnp_TransactionStatus === '02') return { state: 'FAILED', data } as const;
    return verifying;
  } catch {
    return verifying;
  }
}
