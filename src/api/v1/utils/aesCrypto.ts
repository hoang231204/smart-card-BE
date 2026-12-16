import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const SALT_LENGTH_BYTES = 16;
const WRAP_FORMAT_VERSION = 'v1';

export const DEFAULT_KDF_ITERATIONS = 100_000;

export interface EncryptedProfilePayload {
  ciphertext: string;
  ivHex: string;
  authTagHex: string;
}

export interface PinWrappedMasterKey {
  wrapped: string;
  saltHex: string;
  iterations: number;
}

/**
 * Resolves the Admin KEK (Key Encryption Key) from environment.
 * Prefers `ADMIN_KEK_AES_KEY`, falls back to legacy `PROFILE_AES_KEY`
 * so existing deployments continue working without downtime.
 */
export function getAdminKek(): Buffer {
  const hexKey = (process.env.ADMIN_KEK_AES_KEY || process.env.PROFILE_AES_KEY || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error('ADMIN_KEK_AES_KEY (or PROFILE_AES_KEY) must be a 64-character HEX string (32 bytes).');
  }
  return Buffer.from(hexKey, 'hex');
}

/**
 * Securely wipes a sensitive key buffer in memory.
 */
export function zeroize(buf: Buffer | null | undefined): void {
  if (buf && Buffer.isBuffer(buf)) {
    buf.fill(0);
  }
}

/**
 * Generates a fresh 256-bit random per-student Master Key (DEK).
 */
export function generateMasterKey(): Buffer {
  return crypto.randomBytes(KEY_LENGTH_BYTES);
}

/**
 * Generates a fresh 128-bit random KDF salt (32 hex chars).
 */
export function generateKdfSaltHex(): string {
  return crypto.randomBytes(SALT_LENGTH_BYTES).toString('hex');
}

/**
 * Derives a 256-bit KEK from a cardholder PIN using PBKDF2-HMAC-SHA256.
 */
export function deriveKekFromPin(
  pin: string,
  saltHex: string,
  iterations = DEFAULT_KDF_ITERATIONS
): Buffer {
  if (!pin || pin.length < 4) {
    throw new Error('PIN must be at least 4 characters for KDF derivation.');
  }
  const salt = Buffer.from(saltHex, 'hex');
  if (salt.length < 8) {
    throw new Error('Invalid KDF salt.');
  }
  return crypto.pbkdf2Sync(pin, salt, iterations, KEY_LENGTH_BYTES, 'sha256');
}

/**
 * Wraps (encrypts) a 32-byte Master Key with a 32-byte KEK using AES-256-GCM
 * bound to `aad` (studentId) to prevent cross-student key swapping.
 * Output format: `v1:<ivHex>:<authTagHex>:<ciphertextBase64>`
 */
export function wrapMasterKey(masterKey: Buffer, kek: Buffer, aad: string): string {
  if (masterKey.length !== KEY_LENGTH_BYTES) {
    throw new Error('Master key must be 32 bytes.');
  }
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, kek, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(masterKey), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${WRAP_FORMAT_VERSION}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('base64')}`;
}

/**
 * Unwraps (decrypts) a wrapped Master Key using the provided KEK and AAD.
 * Throws if KEK (wrong PIN) or AAD (wrong studentId) does not match.
 */
export function unwrapMasterKey(wrapped: string, kek: Buffer, aad: string): Buffer {
  const parts = wrapped.split(':');
  if (parts.length !== 4 || parts[0] !== WRAP_FORMAT_VERSION) {
    throw new Error('Unsupported wrapped master key format.');
  }
  const [, ivHex, tagHex, cipherB64] = parts;
  const decipher = crypto.createDecipheriv(ALGORITHM, kek, Buffer.from(ivHex, 'hex'));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherB64, 'base64')),
    decipher.final(),
  ]);
  if (decrypted.length !== KEY_LENGTH_BYTES) {
    zeroize(decrypted);
    throw new Error('Unwrapped master key has invalid length.');
  }
  return decrypted;
}

/**
 * Wraps a Master Key using a KEK derived from the student's PIN (PBKDF2-HMAC-SHA256).
 */
export function wrapMasterKeyWithPin(
  masterKey: Buffer,
  pin: string,
  studentId: string,
  iterations = DEFAULT_KDF_ITERATIONS
): PinWrappedMasterKey {
  const saltHex = generateKdfSaltHex();
  const kek = deriveKekFromPin(pin, saltHex, iterations);
  try {
    const wrapped = wrapMasterKey(masterKey, kek, studentId);
    return { wrapped, saltHex, iterations };
  } finally {
    zeroize(kek);
  }
}

/**
 * Unwraps a Master Key using a KEK derived from the student's PIN.
 */
export function unwrapMasterKeyWithPin(
  wrapped: string,
  pin: string,
  saltHex: string,
  iterations: number,
  studentId: string
): Buffer {
  const kek = deriveKekFromPin(pin, saltHex, iterations || DEFAULT_KDF_ITERATIONS);
  try {
    return unwrapMasterKey(wrapped, kek, studentId);
  } finally {
    zeroize(kek);
  }
}

/**
 * Wraps a Master Key with the Admin KEK (`ADMIN_KEK_AES_KEY` / `PROFILE_AES_KEY`)
 * for admin management and forgotten-PIN recovery.
 */
export function wrapMasterKeyWithAdminKek(masterKey: Buffer, studentId: string): string {
  const adminKek = getAdminKek();
  try {
    return wrapMasterKey(masterKey, adminKek, studentId);
  } finally {
    zeroize(adminKek);
  }
}

/**
 * Unwraps a Master Key using the Admin KEK.
 */
export function unwrapMasterKeyWithAdminKek(wrapped: string, studentId: string): Buffer {
  const adminKek = getAdminKek();
  try {
    return unwrapMasterKey(wrapped, adminKek, studentId);
  } finally {
    zeroize(adminKek);
  }
}

/**
 * Encrypts a profile object with an explicit 32-byte Master Key (DEK).
 */
export function encryptProfileWithKey<T>(profileObj: T, key: Buffer): EncryptedProfilePayload {
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const plaintext = JSON.stringify(profileObj);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
  };
}

/**
 * Decrypts a profile object with an explicit 32-byte Master Key (DEK).
 */
export function decryptProfileWithKey<T = Record<string, unknown>>(
  { ciphertext, ivHex, authTagHex }: EncryptedProfilePayload,
  key: Buffer
): T {
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

/**
 * Legacy helper: encrypts directly with `ADMIN_KEK_AES_KEY` / `PROFILE_AES_KEY`.
 * Kept for backward compatibility.
 */
export function encryptProfile<T>(profileObj: T): EncryptedProfilePayload {
  const key = getAdminKek();
  try {
    return encryptProfileWithKey(profileObj, key);
  } finally {
    zeroize(key);
  }
}

/**
 * Legacy helper: decrypts directly with `ADMIN_KEK_AES_KEY` / `PROFILE_AES_KEY`.
 * Used as fallback for student records created before 2-layer Master Key wrapping.
 */
export function decryptProfile<T = Record<string, unknown>>(
  payload: EncryptedProfilePayload
): T {
  const key = getAdminKek();
  try {
    return decryptProfileWithKey<T>(payload, key);
  } finally {
    zeroize(key);
  }
}
