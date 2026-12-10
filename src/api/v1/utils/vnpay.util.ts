import crypto from 'crypto';
import { Request } from 'express';
import { env } from '../../../config/env';

/**
 * Formats a Date into VNPay's yyyyMMddHHmmss string strictly in Asia/Ho_Chi_Minh (GMT+7),
 * regardless of the host server's local timezone (e.g. UTC on Render).
 */
export function formatVnpayDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}${get('month')}${get('day')}${hour}${get('minute')}${get('second')}`;
}

/**
 * Extracts real client IPv4 address from Express Request (handling reverse proxies like Render).
 */
export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    typeof forwarded === 'string' && forwarded.trim()
      ? forwarded.split(',')[0].trim()
      : Array.isArray(forwarded) && forwarded.length > 0
        ? forwarded[0].trim()
        : req.ip || req.socket?.remoteAddress || '127.0.0.1';

  const cleaned = rawIp.replace(/^::ffff:/i, '').trim();
  if (!cleaned || cleaned === '::1') {
    return '127.0.0.1';
  }
  return cleaned;
}

/**
 * VNPay requires spaces encoded as '+' and keys sorted alphabetically before HMAC-SHA512.
 */
function vnpayEncode(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, '+');
}

export function buildSortedSignData(params: Record<string, string | number>): string {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
    .sort()
    .map((key) => `${vnpayEncode(key)}=${vnpayEncode(String(params[key]))}`)
    .join('&');
}

export function createHmacSha512(data: string, secret: string): string {
  return crypto.createHmac('sha512', secret).update(Buffer.from(data, 'utf-8')).digest('hex');
}

export function generateVnpTxnRef(now: Date): string {
  const datePart = formatVnpayDate(now); // 14 chars
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase(); // 6 chars
  return `DEP${datePart}${randPart}`; // 23 chars
}

export function sanitizeOrderInfo(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 _.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

export function buildVnpayPaymentUrl(params: {
  txnRef: string;
  amountVnd: number;
  orderInfo: string;
  ipAddr: string;
  createDate: string;
  expireDate: string;
  locale?: 'vn' | 'en';
  bankCode?: string;
  returnUrl?: string;
}): string {
  const vnpParams: Record<string, string | number> = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: env.vnpay.tmnCode,
    vnp_Locale: params.locale ?? 'vn',
    vnp_CurrCode: 'VND',
    vnp_TxnRef: params.txnRef,
    vnp_OrderInfo: sanitizeOrderInfo(params.orderInfo),
    vnp_OrderType: 'other',
    vnp_Amount: Math.round(params.amountVnd) * 100,
    vnp_ReturnUrl: params.returnUrl ?? env.vnpay.returnUrl,
    vnp_IpAddr: params.ipAddr,
    vnp_CreateDate: params.createDate,
    vnp_ExpireDate: params.expireDate,
  };

  if (params.bankCode?.trim()) {
    vnpParams.vnp_BankCode = params.bankCode.trim();
  }

  const signData = buildSortedSignData(vnpParams);
  const secureHash = createHmacSha512(signData, env.vnpay.hashSecret);

  return `${env.vnpay.url}?${signData}&vnp_SecureHash=${secureHash}`;
}

export function verifyVnpaySignature(
  rawQuery: Record<string, unknown>,
  hashSecret = env.vnpay.hashSecret
): boolean {
  const receivedHash =
    typeof rawQuery.vnp_SecureHash === 'string' ? rawQuery.vnp_SecureHash.trim() : '';
  if (!receivedHash || !hashSecret) {
    return false;
  }

  const filtered: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawQuery)) {
    if (key === 'vnp_SecureHash' || key === 'vnp_SecureHashType') {
      continue;
    }
    if (typeof val === 'string' && val !== '') {
      filtered[key] = val;
    } else if (Array.isArray(val) && typeof val[0] === 'string' && val[0] !== '') {
      filtered[key] = val[0];
    }
  }

  const signData = buildSortedSignData(filtered);
  const expectedHash = createHmacSha512(signData, hashSecret);

  const a = Buffer.from(receivedHash.toLowerCase(), 'utf8');
  const b = Buffer.from(expectedHash.toLowerCase(), 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export interface VnpayQueryDrResponse {
  vnp_ResponseCode?: string;
  vnp_TransactionStatus?: string;
  vnp_TransactionNo?: string;
  vnp_BankCode?: string;
  vnp_PayDate?: string;
  vnp_Amount?: string;
  vnp_Message?: string;
  [key: string]: unknown;
}

/**
 * Calls VNPay QueryDR API (vnp_Command=querydr) to check real transaction status
 * when IPN was missed or timed out.
 */
export async function queryVnpayTransaction(params: {
  txnRef: string;
  transactionDate: string; // vnp_CreateDate of original order
  orderInfo: string;
  ipAddr: string;
}): Promise<VnpayQueryDrResponse> {
  const now = new Date();
  const requestId = `${formatVnpayDate(now)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const createDate = formatVnpayDate(now);
  const version = '2.1.0';
  const command = 'querydr';
  const tmnCode = env.vnpay.tmnCode;
  const orderInfo = sanitizeOrderInfo(params.orderInfo);

  const signData = [
    requestId,
    version,
    command,
    tmnCode,
    params.txnRef,
    params.transactionDate,
    createDate,
    params.ipAddr,
    orderInfo,
  ].join('|');

  const secureHash = createHmacSha512(signData, env.vnpay.hashSecret);

  const response = await fetch(env.vnpay.apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      vnp_RequestId: requestId,
      vnp_Version: version,
      vnp_Command: command,
      vnp_TmnCode: tmnCode,
      vnp_TxnRef: params.txnRef,
      vnp_OrderInfo: orderInfo,
      vnp_TransactionDate: params.transactionDate,
      vnp_CreateDate: createDate,
      vnp_IpAddr: params.ipAddr,
      vnp_SecureHash: secureHash,
    }),
  });

  if (!response.ok) {
    throw new Error(`VNPay QueryDR failed with HTTP ${response.status}`);
  }

  return (await response.json()) as VnpayQueryDrResponse;
}
