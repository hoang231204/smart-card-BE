import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOrderVietqrTransferContent,
  buildVietqrImageUrl,
  buildVietqrTransferContent,
  extractOrderVietqrRef,
  extractVietqrTxnRef,
  generateOrderVietqrRef,
  generateVietqrTxnRef,
  verifySepayAuthorization,
} from '../src/api/v1/utils/vietqr.util';

test('generateVietqrTxnRef generates SC + YYMMDD + 6 uppercase hex chars', () => {
  const ref = generateVietqrTxnRef(new Date('2026-12-17T03:00:00.000Z'));
  assert.match(ref, /^SC261217[0-9A-F]{6}$/);
  assert.equal(buildVietqrTransferContent(ref), `NAP ${ref}`);
});

test('buildVietqrImageUrl builds valid VietQR quick link URL', () => {
  const url = buildVietqrImageUrl({
    bankId: 'mb',
    accountNo: '0123456789',
    accountName: 'NGUYEN VAN A',
    template: 'compact2',
    amount: 50000,
    transferContent: 'NAP SC261217A1B2C3',
  });
  assert.ok(url.startsWith('https://img.vietqr.io/image/MB-0123456789-compact2.png?'));
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('amount'), '50000');
  assert.equal(parsed.searchParams.get('addInfo'), 'NAP SC261217A1B2C3');
  assert.equal(parsed.searchParams.get('accountName'), 'NGUYEN VAN A');
});

test('extractVietqrTxnRef parses reference from clean and bank-mangled descriptions', () => {
  assert.equal(extractVietqrTxnRef('NAP SC261217A1B2C3'), 'SC261217A1B2C3');
  assert.equal(
    extractVietqrTxnRef('MBVCB.123456.NAPSC261217a1b2c3.CT TU 01234'),
    'SC261217A1B2C3'
  );
  assert.equal(
    extractVietqrTxnRef(null, 'CHUYEN KHOAN NAP SC-261217-A1B2C3'),
    'SC261217A1B2C3'
  );
  assert.equal(extractVietqrTxnRef('CHUYEN TIEN AN TRUA'), null);
});

test('verifySepayAuthorization validates Apikey header safely', () => {
  assert.equal(verifySepayAuthorization('Apikey my-secret-key-123', 'my-secret-key-123'), true);
  assert.equal(verifySepayAuthorization('apikey my-secret-key-123', 'my-secret-key-123'), true);
  assert.equal(verifySepayAuthorization('Bearer my-secret-key-123', 'my-secret-key-123'), true);
  assert.equal(verifySepayAuthorization('Apikey wrong-key', 'my-secret-key-123'), false);
  assert.equal(verifySepayAuthorization(undefined, 'my-secret-key-123'), false);
  assert.equal(verifySepayAuthorization('Apikey my-secret-key-123', ''), false);
});

test('generateOrderVietqrRef and extractOrderVietqrRef handle TT direct order payments', () => {
  const ref = generateOrderVietqrRef(new Date('2026-12-25T05:00:00.000Z'));
  assert.match(ref, /^TT261225[0-9A-F]{6}$/);
  assert.equal(buildOrderVietqrTransferContent(ref), `TT ${ref}`);
  assert.equal(extractOrderVietqrRef(`TT ${ref}`), ref);
  assert.equal(extractOrderVietqrRef(`MBVCB.9988.${ref.toLowerCase()}.CT`), ref);
  assert.equal(extractOrderVietqrRef('NAP SC261225A1B2C3'), null);
});
