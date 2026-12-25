import crypto from 'crypto';

const TXN_REF_REGEX = /SC\d{6}[A-Z0-9]{6}/i;
const ORDER_REF_REGEX = /TT\d{6}[A-Z0-9]{6}/i;

/**
 * Generates a compact, bank-friendly unique transaction reference:
 * `SC` + `YYMMDD` + 6 uppercase hex chars (total 14 chars, e.g. SC2612174F8A9C).
 */
export function generateVietqrTxnRef(now: Date = new Date()): string {
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const yy = String(vnTime.getUTCFullYear()).slice(-2);
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SC${yy}${mm}${dd}${rand}`;
}

/**
 * Standard transfer description displayed to the student and embedded in the VietQR code.
 */
export function buildVietqrTransferContent(txnRef: string): string {
  return `NAP ${txnRef}`;
}

/**
 * Generates a unique direct-payment reference for Orders: `TT` + `YYMMDD` + 6 uppercase hex chars.
 */
export function generateOrderVietqrRef(now: Date = new Date()): string {
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const yy = String(vnTime.getUTCFullYear()).slice(-2);
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `TT${yy}${mm}${dd}${rand}`;
}

export function buildOrderVietqrTransferContent(orderRef: string): string {
  return `TT ${orderRef}`;
}

/**
 * Builds an official VietQR Quick Link image URL.
 * Docs: https://www.vietqr.io/danh-sach-api/link-tao-ma-nhanh/
 */
export function buildVietqrImageUrl(params: {
  bankId: string;
  accountNo: string;
  accountName: string;
  template?: string;
  amount: number;
  transferContent: string;
}): string {
  const bankId = encodeURIComponent(params.bankId.trim().toUpperCase());
  const accountNo = encodeURIComponent(params.accountNo.trim());
  const template = encodeURIComponent((params.template ?? 'compact2').trim() || 'compact2');
  const query = new URLSearchParams({
    amount: String(Math.round(params.amount)),
    addInfo: params.transferContent.trim(),
  });
  if (params.accountName.trim()) {
    query.set('accountName', params.accountName.trim());
  }
  return `https://img.vietqr.io/image/${bankId}-${accountNo}-${template}.png?${query.toString()}`;
}

/**
 * Extracts our `SCYYMMDDXXXXXX` reference from a bank transfer description.
 * Handles Vietnamese banks that strip spaces or prepend/append extra routing codes.
 */
export function extractVietqrTxnRef(...candidates: Array<string | null | undefined>): string | null {
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const directMatch = TXN_REF_REGEX.exec(raw);
    if (directMatch) {
      return directMatch[0].toUpperCase();
    }
    // Fallback: remove non-alphanumeric chars in case bank inserted hyphens or spaces
    const compact = raw.replace(/[^A-Za-z0-9]/g, '');
    const compactMatch = TXN_REF_REGEX.exec(compact);
    if (compactMatch) {
      return compactMatch[0].toUpperCase();
    }
  }
  return null;
}

/**
 * Extracts our `TTYYMMDDXXXXXX` direct-order-payment reference from a bank transfer description.
 */
export function extractOrderVietqrRef(...candidates: Array<string | null | undefined>): string | null {
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const directMatch = ORDER_REF_REGEX.exec(raw);
    if (directMatch) {
      return directMatch[0].toUpperCase();
    }
    const compact = raw.replace(/[^A-Za-z0-9]/g, '');
    const compactMatch = ORDER_REF_REGEX.exec(compact);
    if (compactMatch) {
      return compactMatch[0].toUpperCase();
    }
  }
  return null;
}

/**
 * Verifies SePay's `Authorization: Apikey <SEPAY_WEBHOOK_API_KEY>` header using timing-safe comparison.
 */
export function verifySepayAuthorization(
  authHeader: string | undefined,
  expectedApiKey: string
): boolean {
  const expected = expectedApiKey.trim();
  if (!expected) {
    // Reject if webhook API key is not configured on the server
    return false;
  }
  if (!authHeader || typeof authHeader !== 'string') {
    return false;
  }

  const trimmed = authHeader.trim();
  let provided = trimmed;
  const prefixMatch = /^(?:apikey|bearer)\s+(.+)$/i.exec(trimmed);
  if (prefixMatch) {
    provided = prefixMatch[1].trim();
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
