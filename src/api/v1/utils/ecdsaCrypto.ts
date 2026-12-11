import crypto from 'crypto';
import { AppError } from '../middlewares/errorHandler';

// ASN.1 SPKI DER prefix for ECDSA secp256r1 (prime256v1) 65-byte uncompressed public key
const SECP256R1_SPKI_PREFIX = Buffer.from(
  '3059301306072a8648ce3d020106082a8648ce3d030107034200',
  'hex'
);

/**
 * Converts a 65-byte uncompressed secp256r1 public key (04 || X(32B) || Y(32B))
 * into SPKI PEM format compatible with Node.js `crypto`.
 */
export function uncompressedPublicKeyToPem(publicKeyHex: string): string {
  const clean = publicKeyHex.trim().replace(/^0x/i, '');
  if (!/^04[0-9a-fA-F]{128}$/.test(clean)) {
    throw new AppError(
      'Public key must be 65 bytes uncompressed hex starting with 04 (130 hex chars)',
      400,
      'INVALID_PUBLIC_KEY'
    );
  }

  const rawKeyBuf = Buffer.from(clean, 'hex');
  const spkiDer = Buffer.concat([SECP256R1_SPKI_PREFIX, rawKeyBuf]);

  // Validate & export canonical PEM via Node crypto
  const keyObj = crypto.createPublicKey({
    key: spkiDer,
    format: 'der',
    type: 'spki',
  });

  return keyObj.export({ format: 'pem', type: 'spki' }).toString();
}

/**
 * Verifies an ECDSA (secp256r1 + SHA-256) IEEE P1363 signature (64B = R || S)
 * over the exact 120-byte message: 116-byte original payload || 4-byte unsigned big-endian counter.
 */
export function verifyTransactionSignature(params: {
  payload116Hex: string;
  counter: number;
  signature64Hex: string;
  publicKeyPem: string;
}): boolean {
  const payloadBuf = Buffer.from(params.payload116Hex, 'hex');
  if (payloadBuf.length !== 116) {
    throw new AppError('Payload for verification must be exactly 116 bytes', 400, 'INVALID_PAYLOAD_LENGTH');
  }

  const sigBuf = Buffer.from(params.signature64Hex, 'hex');
  if (sigBuf.length !== 64) {
    return false;
  }

  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(params.counter >>> 0, 0);

  const data120Bytes = Buffer.concat([payloadBuf, counterBuf]);

  try {
    return crypto.verify(
      'sha256',
      data120Bytes,
      {
        key: params.publicKeyPem,
        dsaEncoding: 'ieee-p1363',
      },
      sigBuf
    );
  } catch {
    return false;
  }
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex').toUpperCase();
}

const AUTH_DOMAIN_PREFIX = Buffer.from('SSC:AUTH:V1', 'ascii'); // 11 bytes

/**
 * Verifies an ECDSA (secp256r1 + SHA-256) IEEE P1363 signature (64B = R || S)
 * produced by AUTHENTICATE_CARD (INS=0x52) over 63 bytes:
 *   "SSC:AUTH:V1"(11B) || cardId(16B) || challenge(32B) || counter(4B big-endian).
 */
export function verifyCardAuthSignature(params: {
  cardId: string;
  challengeHex: string;
  counter: number;
  signature64Hex: string;
  publicKeyPem: string;
}): boolean {
  const cleanUuid = params.cardId.replace(/-/g, '').trim();
  if (!/^[0-9a-fA-F]{32}$/.test(cleanUuid)) {
    return false;
  }
  const cardIdBuf = Buffer.from(cleanUuid, 'hex');
  const challengeBuf = Buffer.from(params.challengeHex.trim(), 'hex');
  const sigBuf = Buffer.from(params.signature64Hex.trim(), 'hex');
  if (challengeBuf.length !== 32 || sigBuf.length !== 64) {
    return false;
  }

  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(params.counter >>> 0, 0);

  const data63Bytes = Buffer.concat([AUTH_DOMAIN_PREFIX, cardIdBuf, challengeBuf, counterBuf]);

  try {
    return crypto.verify(
      'sha256',
      data63Bytes,
      {
        key: params.publicKeyPem,
        dsaEncoding: 'ieee-p1363',
      },
      sigBuf
    );
  } catch {
    return false;
  }
}

export function randomHex(byteLength: number): string {
  return crypto.randomBytes(byteLength).toString('hex').toUpperCase();
}
