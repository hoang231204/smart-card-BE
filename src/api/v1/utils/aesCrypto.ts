import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

export interface EncryptedProfilePayload {
  ciphertext: string;
  ivHex: string;
  authTagHex: string;
}

function getKey(): Buffer {
  const hexKey = process.env.PROFILE_AES_KEY;
  if (!hexKey || hexKey.length !== 64) {
    throw new Error('PROFILE_AES_KEY must be a 64-character HEX string (32 bytes).');
  }
  return Buffer.from(hexKey, 'hex');
}

export function encryptProfile<T>(profileObj: T): EncryptedProfilePayload {
  const key = getKey();
  const iv = crypto.randomBytes(12); // 12 bytes standard GCM
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const plaintext = JSON.stringify(profileObj);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag(); // 16 bytes

  return {
    ciphertext: encrypted.toString('base64'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
  };
}

export function decryptProfile<T = Record<string, unknown>>({
  ciphertext,
  ivHex,
  authTagHex,
}: EncryptedProfilePayload): T {
  const key = getKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}
