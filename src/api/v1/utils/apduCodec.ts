import { AppError } from '../middlewares/errorHandler';

export const DEFAULT_APPLET_AID = 'A00000000101';
export const PROTOCOL_VERSION = 0x01;

export type ApduCommandName =
  | 'SELECT'
  | 'INITIALIZE_CARD'
  | 'GET_CARD_INFO'
  | 'GET_CARD_STATUS'
  | 'VERIFY_PIN'
  | 'CHANGE_PIN'
  | 'GET_PIN_STATUS'
  | 'RESET_PIN'
  | 'GENERATE_KEY_PAIR'
  | 'GET_PUBLIC_KEY'
  | 'GET_COUNTER'
  | 'SIGN_TRANSACTION'
  | 'AUTHENTICATE_CARD'
  | 'BLOCK_CARD'
  | 'UNBLOCK_CARD'
  | 'TERMINATE_CARD'
  | 'SET_PROFILE'
  | 'GET_PROFILE'
  | 'WRITE_PHOTO'
  | 'READ_PHOTO'
  | 'GET_PHOTO_INFO'
  | 'CLEAR_PHOTO';

const SENSITIVE_COMMANDS = new Set<ApduCommandName>([
  'INITIALIZE_CARD',
  'VERIFY_PIN',
  'CHANGE_PIN',
  'RESET_PIN',
]);

function toHexByte(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new AppError(`Invalid byte value: ${value}`, 400, 'INVALID_APDU_DATA');
  }
  return value.toString(16).padStart(2, '0').toUpperCase();
}

export function uuidTo16Bytes(uuid: string): Buffer {
  const clean = uuid.replace(/-/g, '').trim();
  if (!/^[0-9a-fA-F]{32}$/.test(clean)) {
    throw new AppError(`Invalid UUID for 16-byte APDU field: ${uuid}`, 400, 'INVALID_UUID');
  }
  return Buffer.from(clean, 'hex');
}

export function bytes16ToUuid(buf: Buffer): string {
  if (buf.length !== 16) {
    throw new AppError('Expected 16 bytes for UUID', 500, 'APDU_PARSE_ERROR');
  }
  const hex = buf.toString('hex').toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function validatePin(pin: string, label = 'PIN'): Buffer {
  const buf = Buffer.from(pin, 'ascii');
  if (buf.length < 4 || buf.length > 8 || !/^[0-9A-Za-z]+$/.test(pin)) {
    throw new AppError(`${label} must be 4-8 ASCII alphanumeric characters`, 400, 'INVALID_PIN_FORMAT');
  }
  return buf;
}

function buildApdu(
  cla: number,
  ins: number,
  p1: number,
  p2: number,
  data?: Buffer,
  le?: number
): string {
  const parts: string[] = [toHexByte(cla), toHexByte(ins), toHexByte(p1), toHexByte(p2)];
  if (data && data.length > 0) {
    if (data.length > 255) {
      throw new AppError('Short APDU data exceeds 255 bytes', 400, 'APDU_TOO_LARGE');
    }
    parts.push(toHexByte(data.length));
    parts.push(data.toString('hex').toUpperCase());
  }
  if (le !== undefined) {
    parts.push(toHexByte(le));
  }
  return parts.join('');
}

// ============================================================
// ENCODERS (11 APDU Commands)
// ============================================================

/** 1. SELECT Applet: 00 A4 04 00 Lc AID */
export function encodeSelect(appletAid = DEFAULT_APPLET_AID): string {
  const aidBuf = Buffer.from(appletAid, 'hex');
  return buildApdu(0x00, 0xa4, 0x04, 0x00, aidBuf);
}

/** 2. INITIALIZE_CARD: 80 10 00 00 Lc proto(1B) cardId(16B) stuIdLen(1B) stuId pinLen(1B) pin */
export function encodeInitializeCard(params: {
  cardId: string;
  studentId: string;
  pin: string;
  protocolVersion?: number;
}): string {
  const protoBuf = Buffer.from([params.protocolVersion ?? PROTOCOL_VERSION]);
  const cardIdBuf = uuidTo16Bytes(params.cardId);
  const stuIdBuf = Buffer.from(params.studentId, 'ascii');
  if (stuIdBuf.length === 0 || stuIdBuf.length > 32) {
    throw new AppError('studentId must be 1-32 ASCII bytes', 400, 'INVALID_STUDENT_ID');
  }
  const pinBuf = validatePin(params.pin, 'PIN');

  const data = Buffer.concat([
    protoBuf,
    cardIdBuf,
    Buffer.from([stuIdBuf.length]),
    stuIdBuf,
    Buffer.from([pinBuf.length]),
    pinBuf,
  ]);
  return buildApdu(0x80, 0x10, 0x00, 0x00, data);
}

/** 3. GET_CARD_INFO: 80 11 00 00 00 */
export function encodeGetCardInfo(): string {
  return buildApdu(0x80, 0x11, 0x00, 0x00, undefined, 0x00);
}

/** 4. GET_CARD_STATUS: 80 12 00 00 06 */
export function encodeGetCardStatus(): string {
  return buildApdu(0x80, 0x12, 0x00, 0x00, undefined, 0x06);
}

/** 5. VERIFY_PIN: 80 20 00 00 Lc pinLen(1B) pin */
export function encodeVerifyPin(pin: string): string {
  const pinBuf = validatePin(pin, 'PIN');
  const data = Buffer.concat([Buffer.from([pinBuf.length]), pinBuf]);
  return buildApdu(0x80, 0x20, 0x00, 0x00, data);
}

/** 6. CHANGE_PIN: 80 21 00 00 Lc oldLen(1B) oldPin newLen(1B) newPin */
export function encodeChangePin(oldPin: string, newPin: string): string {
  const oldBuf = validatePin(oldPin, 'oldPin');
  const newBuf = validatePin(newPin, 'newPin');
  const data = Buffer.concat([
    Buffer.from([oldBuf.length]),
    oldBuf,
    Buffer.from([newBuf.length]),
    newBuf,
  ]);
  return buildApdu(0x80, 0x21, 0x00, 0x00, data);
}

/** 7. GET_PIN_STATUS: 80 22 00 00 04 */
export function encodeGetPinStatus(): string {
  return buildApdu(0x80, 0x22, 0x00, 0x00, undefined, 0x04);
}

/** 7b. RESET_PIN (Admin): 80 23 00 00 Lc newPinLen(1B) newPin */
export function encodeResetPin(newPin: string): string {
  const pinBuf = validatePin(newPin, 'newPin');
  const data = Buffer.concat([Buffer.from([pinBuf.length]), pinBuf]);
  return buildApdu(0x80, 0x23, 0x00, 0x00, data);
}

/** 8. GENERATE_KEY_PAIR: 80 30 00 00 */
export function encodeGenerateKeyPair(): string {
  return buildApdu(0x80, 0x30, 0x00, 0x00);
}

/** 9. GET_PUBLIC_KEY: 80 31 00 00 43 */
export function encodeGetPublicKey(): string {
  return buildApdu(0x80, 0x31, 0x00, 0x00, undefined, 0x43);
}

/** 10. GET_COUNTER: 80 32 00 00 04 */
export function encodeGetCounter(): string {
  return buildApdu(0x80, 0x32, 0x00, 0x00, undefined, 0x04);
}

/** 11. BLOCK_CARD: 80 60 00 00 */
export function encodeBlockCard(): string {
  return buildApdu(0x80, 0x60, 0x00, 0x00);
}

/** 12. UNBLOCK_CARD: 80 61 P1 00 (P1=00 from BLOCKED, P1=01 from TERMINATED by Admin) */
export function encodeUnblockCard(fromTerminated = false): string {
  return buildApdu(0x80, 0x61, fromTerminated ? 0x01 : 0x00, 0x00);
}

/** 13. TERMINATE_CARD: 80 62 00 00 */
export function encodeTerminateCard(): string {
  return buildApdu(0x80, 0x62, 0x00, 0x00);
}

/**
 * Builds the exact 116-byte payload for SIGN_TRANSACTION:
 * proto(1B) + payId(16B) + cardId(16B) + amount(8B) + currency(3B)
 * + merchantHash(32B) + challenge(32B) + expiresAt(8B)
 */
export function buildSignTransactionPayload(params: {
  protocolVersion?: number;
  paymentId: string;
  cardId: string;
  amount: bigint | number;
  currency?: string;
  merchantHashHex: string;
  challengeHex: string;
  expiresAtUnix: bigint | number;
}): Buffer {
  const protoBuf = Buffer.from([params.protocolVersion ?? PROTOCOL_VERSION]);
  const payIdBuf = uuidTo16Bytes(params.paymentId);
  const cardIdBuf = uuidTo16Bytes(params.cardId);

  const amountBig = BigInt(params.amount);
  if (amountBig <= 0n) {
    throw new AppError('Payment amount must be positive', 400, 'INVALID_AMOUNT');
  }
  const amountBuf = Buffer.alloc(8);
  amountBuf.writeBigUInt64BE(amountBig, 0);

  const currency = params.currency ?? 'VND';
  const currencyBuf = Buffer.from(currency, 'ascii');
  if (currencyBuf.length !== 3) {
    throw new AppError('Currency must be 3 ASCII characters', 400, 'INVALID_CURRENCY');
  }

  const merchantHashBuf = Buffer.from(params.merchantHashHex, 'hex');
  if (merchantHashBuf.length !== 32) {
    throw new AppError('merchantHashHex must be 32 bytes (64 hex chars)', 400, 'INVALID_MERCHANT_HASH');
  }

  const challengeBuf = Buffer.from(params.challengeHex, 'hex');
  if (challengeBuf.length !== 32) {
    throw new AppError('challengeHex must be 32 bytes (64 hex chars)', 400, 'INVALID_CHALLENGE');
  }

  const expiresBuf = Buffer.alloc(8);
  expiresBuf.writeBigUInt64BE(BigInt(params.expiresAtUnix), 0);

  const payload = Buffer.concat([
    protoBuf,
    payIdBuf,
    cardIdBuf,
    amountBuf,
    currencyBuf,
    merchantHashBuf,
    challengeBuf,
    expiresBuf,
  ]);

  if (payload.length !== 116) {
    throw new AppError(`Expected 116-byte payload, got ${payload.length}`, 500, 'PAYLOAD_ENCODE_ERROR');
  }
  return payload;
}

/** 11. SIGN_TRANSACTION: 80 50 00 00 74 <116B payload> 00 */
export function encodeSignTransaction(payload116Hex: string): string {
  const payloadBuf = Buffer.from(payload116Hex, 'hex');
  if (payloadBuf.length !== 116) {
    throw new AppError('SIGN_TRANSACTION payload must be exactly 116 bytes', 400, 'INVALID_PAYLOAD_LENGTH');
  }
  return buildApdu(0x80, 0x50, 0x00, 0x00, payloadBuf, 0x00);
}

/** 12. AUTHENTICATE_CARD (PIN-less tap-to-check-in): 80 52 00 00 20 <32B challenge> 00 */
export function encodeAuthenticateCard(challenge32Hex: string): string {
  const challengeBuf = Buffer.from(challenge32Hex.trim(), 'hex');
  if (challengeBuf.length !== 32) {
    throw new AppError('AUTHENTICATE_CARD challenge must be exactly 32 bytes', 400, 'INVALID_CHALLENGE_LENGTH');
  }
  return buildApdu(0x80, 0x52, 0x00, 0x00, challengeBuf, 0x00);
}

// ============================================================
// DECODERS
// ============================================================

export interface DecodedCardInfo {
  protocolVersion: number;
  state: number;
  cardId: string;
  studentId: string;
  credentialVersion: number;
}

export function decodeCardInfo(dataHex: string): DecodedCardInfo {
  const buf = Buffer.from(dataHex, 'hex');
  if (buf.length < 20) {
    throw new AppError('GET_CARD_INFO response too short', 502, 'APDU_PARSE_ERROR');
  }
  const protocolVersion = buf.readUInt8(0);
  const state = buf.readUInt8(1);
  const cardId = bytes16ToUuid(buf.subarray(2, 18));
  const stuIdLen = buf.readUInt8(18);
  if (buf.length < 19 + stuIdLen + 1) {
    throw new AppError('GET_CARD_INFO response truncated', 502, 'APDU_PARSE_ERROR');
  }
  const studentId = buf.subarray(19, 19 + stuIdLen).toString('ascii');
  const credentialVersion = buf.readUInt8(19 + stuIdLen);

  return { protocolVersion, state, cardId, studentId, credentialVersion };
}

export interface DecodedCardStatus {
  state: number;
  pinBlocked: boolean;
  attemptsRemaining: number;
  pinValidated: boolean;
  keyInitialized: boolean;
  profileInitialized: boolean;
}

export function decodeCardStatus(dataHex: string): DecodedCardStatus {
  const buf = Buffer.from(dataHex, 'hex');
  if (buf.length < 6) {
    throw new AppError('GET_CARD_STATUS response must be at least 6 bytes', 502, 'APDU_PARSE_ERROR');
  }
  return {
    state: buf.readUInt8(0),
    pinBlocked: buf.readUInt8(1) === 1,
    attemptsRemaining: buf.readUInt8(2),
    pinValidated: buf.readUInt8(3) === 1,
    keyInitialized: buf.readUInt8(4) === 1,
    profileInitialized: buf.readUInt8(5) === 1,
  };
}

export interface DecodedPinStatus {
  pinInitialized: boolean;
  pinValidated: boolean;
  attemptsRemaining: number;
  pinBlocked: boolean;
}

export function decodePinStatus(dataHex: string): DecodedPinStatus {
  const buf = Buffer.from(dataHex, 'hex');
  if (buf.length < 4) {
    throw new AppError('GET_PIN_STATUS response must be at least 4 bytes', 502, 'APDU_PARSE_ERROR');
  }
  return {
    pinInitialized: buf.readUInt8(0) === 1,
    pinValidated: buf.readUInt8(1) === 1,
    attemptsRemaining: buf.readUInt8(2),
    pinBlocked: buf.readUInt8(3) === 1,
  };
}

export interface DecodedPublicKey {
  algorithm: number;
  keyLength: number;
  publicKeyHex: string; // 65 bytes uncompressed: 04 || X(32B) || Y(32B)
}

export function decodePublicKey(dataHex: string): DecodedPublicKey {
  const buf = Buffer.from(dataHex, 'hex');
  if (buf.length < 67) {
    throw new AppError('GET_PUBLIC_KEY response must be 67 bytes (01 41 + 65B)', 502, 'APDU_PARSE_ERROR');
  }
  const algorithm = buf.readUInt8(0);
  const keyLength = buf.readUInt8(1);
  if (keyLength !== 65 || buf.readUInt8(2) !== 0x04) {
    throw new AppError('Unexpected ECDSA uncompressed public key format', 502, 'APDU_PARSE_ERROR');
  }
  const publicKeyHex = buf.subarray(2, 67).toString('hex').toUpperCase();
  return { algorithm, keyLength, publicKeyHex };
}

export function decodeCounter(dataHex: string): number {
  const buf = Buffer.from(dataHex, 'hex');
  if (buf.length < 4) {
    throw new AppError('GET_COUNTER response must be 4 bytes', 502, 'APDU_PARSE_ERROR');
  }
  return buf.readUInt32BE(0);
}

export interface DecodedSignTransaction {
  counter: number;
  signatureLength: number;
  signatureHex: string; // 64 bytes R(32B) || S(32B)
}

export function decodeSignTransaction(dataHex: string): DecodedSignTransaction {
  const buf = Buffer.from(dataHex, 'hex');
  if (buf.length < 69) {
    throw new AppError('SIGN_TRANSACTION response must be 69 bytes (4B counter + 1B len + 64B sig)', 502, 'APDU_PARSE_ERROR');
  }
  const counter = buf.readUInt32BE(0);
  const signatureLength = buf.readUInt8(4);
  if (signatureLength !== 64) {
    throw new AppError(`Expected 64-byte IEEE P1363 signature, got ${signatureLength}`, 502, 'APDU_PARSE_ERROR');
  }
  const signatureHex = buf.subarray(5, 69).toString('hex').toUpperCase();
  return { counter, signatureLength, signatureHex };
}

// ============================================================
// STATUS WORD (SW1 SW2) MAPPER & LOG MASKING
// ============================================================

export interface ParsedStatusWord {
  ok: boolean;
  statusWord: string;
  code: string;
  message: string;
  httpStatus: number;
  attemptsRemaining?: number;
}

export function parseStatusWord(statusWordRaw: string): ParsedStatusWord {
  const sw = statusWordRaw.toUpperCase();

  if (sw === '9000') {
    return { ok: true, statusWord: sw, code: 'OK', message: 'Success', httpStatus: 200 };
  }

  if (sw.startsWith('63C')) {
    const remaining = parseInt(sw.charAt(3), 16);
    if (remaining === 0) {
      return {
        ok: false,
        statusWord: sw,
        code: 'PIN_BLOCKED',
        message: 'Card PIN is blocked due to too many failed attempts.',
        httpStatus: 423,
        attemptsRemaining: 0,
      };
    }
    return {
      ok: false,
      statusWord: sw,
      code: 'WRONG_PIN',
      message: `Incorrect PIN. ${remaining} attempt(s) remaining.`,
      httpStatus: 400,
      attemptsRemaining: remaining,
    };
  }

  switch (sw) {
    case '6983':
      return {
        ok: false,
        statusWord: sw,
        code: 'PIN_BLOCKED',
        message: 'Card PIN is blocked due to too many failed attempts.',
        httpStatus: 423,
        attemptsRemaining: 0,
      };
    case '6982':
      return {
        ok: false,
        statusWord: sw,
        code: 'PIN_NOT_VERIFIED',
        message: 'Security status not satisfied. Please verify PIN first.',
        httpStatus: 403,
      };
    case '6985':
      return {
        ok: false,
        statusWord: sw,
        code: 'CONDITIONS_NOT_SATISFIED',
        message: 'Card state conditions not satisfied for this command.',
        httpStatus: 409,
      };
    case '6A80':
      return {
        ok: false,
        statusWord: sw,
        code: 'INCORRECT_DATA',
        message: 'Incorrect APDU command parameters or data.',
        httpStatus: 400,
      };
    case '6A82':
      return {
        ok: false,
        statusWord: sw,
        code: 'APPLET_NOT_FOUND',
        message: 'Applet or file not found on smart card.',
        httpStatus: 404,
      };
    case '6700':
      return {
        ok: false,
        statusWord: sw,
        code: 'WRONG_LENGTH',
        message: 'Wrong APDU command length.',
        httpStatus: 400,
      };
    case '6D00':
      return {
        ok: false,
        statusWord: sw,
        code: 'INS_NOT_SUPPORTED',
        message: 'APDU instruction not supported by applet.',
        httpStatus: 400,
      };
    case '9A01':
      return {
        ok: false,
        statusWord: sw,
        code: 'CARD_UNINITIALIZED',
        message: 'Card is uninitialized (9A01). Please initialize the card first.',
        httpStatus: 409,
      };
    case '9A02':
      return {
        ok: false,
        statusWord: sw,
        code: 'CARD_BLOCKED',
        message: 'Card is blocked (9A02) due to PIN lock or admin block.',
        httpStatus: 423,
      };
    case '9A03':
      return {
        ok: false,
        statusWord: sw,
        code: 'CARD_TERMINATED',
        message: 'Card is terminated (9A03). Only an admin can unblock it.',
        httpStatus: 423,
      };
    case '9A05':
      return {
        ok: false,
        statusWord: sw,
        code: 'KEY_PAIR_ALREADY_INIT',
        message: 'Key pair is already initialized on this card (9A05).',
        httpStatus: 409,
      };
    case '9A06':
      return {
        ok: false,
        statusWord: sw,
        code: 'PIN_FORMAT_INVALID',
        message:
          'Mã PIN không hợp lệ (9A06): chỉ gồm chữ số, không trùng PIN cũ, không dùng số lặp (vd: 111111) hoặc số liên tiếp (vd: 123456, 654321).',
        httpStatus: 400,
      };
    case '9A07':
      return {
        ok: false,
        statusWord: sw,
        code: 'INVALID_PAYLOAD',
        message: 'Transaction payload length, cardId, or protocol version is invalid (9A07).',
        httpStatus: 400,
      };
    case '9A08':
      return {
        ok: false,
        statusWord: sw,
        code: 'COUNTER_EXHAUSTED',
        message: 'Card transaction counter exhausted (9A08). Please issue a replacement card.',
        httpStatus: 409,
      };
    case '9A09':
      return {
        ok: false,
        statusWord: sw,
        code: 'PROFILE_NOT_INIT',
        message: 'Student profile has not been written to this card (9A09).',
        httpStatus: 404,
      };
    case '9A0B':
      return {
        ok: false,
        statusWord: sw,
        code: 'CARD_ALREADY_INIT',
        message: 'Card is already initialized (9A0B).',
        httpStatus: 409,
      };
    case '9A0C':
      return {
        ok: false,
        statusWord: sw,
        code: 'PHOTO_NOT_INIT',
        message: 'Student photo has not been written to this card (9A0C).',
        httpStatus: 404,
      };
    default:
      return {
        ok: false,
        statusWord: sw,
        code: `CARD_ERROR_${sw}`,
        message: `Smart card returned error status word ${sw}.`,
        httpStatus: 400,
      };
  }
}

/**
 * Masks sensitive APDU payloads (INITIALIZE_CARD, VERIFY_PIN, CHANGE_PIN)
 * so raw PIN bytes are NEVER logged or stored in apdu_logs.
 */
export function maskSensitiveApdu(commandName: ApduCommandName, rawCommandHex: string): string {
  const upper = rawCommandHex.toUpperCase();
  if (SENSITIVE_COMMANDS.has(commandName)) {
    const header = upper.slice(0, 8);
    return `${header}[MASKED]`;
  }
  return upper.slice(0, 512);
}

// ============================================================
// PROFILE TLV (80/90 40) & PHOTO (80/90 42) ENCODERS
// ============================================================

export interface CardProfileTlvInput {
  studentCode: string;
  fullName?: string;
  email?: string;
  faculty?: string;
  major?: string;
  className?: string;
  academicYear?: string;
  dateOfBirth?: string;
}

const PROFILE_TLV_MAX_BYTES = 1024;
const PROFILE_CHUNK_SIZE = 200;
export const PHOTO_MAX_BYTES = 15360;
const PHOTO_CHUNK_SIZE = 250;

/**
 * Encodes student profile fields into TLV v1 bytes:
 * version(0x01) + [tag(1B) | len(1B) | utf8Value]*
 * Tags: 01=studentCode, 02=fullName, 03=email, 04=faculty, 05=major, 06=className, 07=academicYear
 * Splits into chunks <= 200B: intermediate chunks use CLA=0x90, final chunk uses CLA=0x80.
 */
export function encodeSetProfileChunks(profile: CardProfileTlvInput): string[] {
  const entries: Array<[number, string | undefined]> = [
    [0x01, profile.studentCode],
    [0x02, profile.fullName],
    [0x03, profile.email],
    [0x04, profile.faculty],
    [0x05, profile.major],
    [0x06, profile.className],
    [0x07, profile.academicYear],
  ];

  const parts: Buffer[] = [Buffer.from([0x01])]; // Schema version 0x01

  for (const [tag, rawVal] of entries) {
    const val = rawVal?.trim();
    if (!val) continue;
    const valBuf = Buffer.from(val, 'utf8');
    if (valBuf.length > 255) {
      throw new AppError(
        `Profile TLV field tag 0x${tag.toString(16).padStart(2, '0')} exceeds 255 UTF-8 bytes`,
        400,
        'PROFILE_TLV_FIELD_TOO_LARGE'
      );
    }
    parts.push(Buffer.from([tag, valBuf.length]), valBuf);
  }

  const tlv = Buffer.concat(parts);
  if (tlv.length < 3) {
    throw new AppError('Profile TLV must contain at least one field', 400, 'INVALID_PROFILE_TLV');
  }
  if (tlv.length > PROFILE_TLV_MAX_BYTES) {
    throw new AppError(
      `Profile TLV (${tlv.length}B) exceeds card limit of ${PROFILE_TLV_MAX_BYTES} bytes`,
      400,
      'PROFILE_TLV_TOO_LARGE'
    );
  }

  const commands: string[] = [];
  for (let offset = 0; offset < tlv.length; offset += PROFILE_CHUNK_SIZE) {
    const chunk = tlv.subarray(offset, Math.min(offset + PROFILE_CHUNK_SIZE, tlv.length));
    const isLast = offset + chunk.length >= tlv.length;
    const cla = isLast ? 0x80 : 0x90;
    commands.push(buildApdu(cla, 0x40, 0x00, 0x00, chunk));
  }
  return commands;
}

/**
 * GET_PROFILE: 80 41 P1 P2 Le (P1 P2 = 16-bit big-endian offset, Le = max bytes <= 200)
 */
export function encodeGetProfileChunk(offset: number, length = PROFILE_CHUNK_SIZE): string {
  const p1 = (offset >> 8) & 0xff;
  const p2 = offset & 0xff;
  const le = Math.min(Math.max(1, length), PROFILE_CHUNK_SIZE);
  return buildApdu(0x80, 0x41, p1, p2, undefined, le);
}

/**
 * Decodes TLV v1 bytes: version(0x01) + [tag(1B) | len(1B) | utf8Value]*
 */
export function decodeProfileTlv(raw: Buffer): Partial<CardProfileTlvInput> {
  if (raw.length < 3) {
    return {};
  }
  const version = raw.readUInt8(0);
  if (version !== 0x01) {
    throw new AppError(`Unsupported profile TLV version: 0x${version.toString(16)}`, 502, 'APDU_PARSE_ERROR');
  }

  const out: Partial<CardProfileTlvInput> = {};
  let pos = 1;
  while (pos + 2 <= raw.length) {
    const tag = raw.readUInt8(pos);
    const len = raw.readUInt8(pos + 1);
    pos += 2;
    if (pos + len > raw.length) {
      break;
    }
    const val = raw.subarray(pos, pos + len).toString('utf8');
    pos += len;

    switch (tag) {
      case 0x01:
        out.studentCode = val;
        break;
      case 0x02:
        out.fullName = val;
        break;
      case 0x03:
        out.email = val;
        break;
      case 0x04:
        out.faculty = val;
        break;
      case 0x05:
        out.major = val;
        break;
      case 0x06:
        out.className = val;
        break;
      case 0x07:
        out.academicYear = val;
        break;
      case 0x08:
        out.dateOfBirth = val;
        break;
      default:
        break;
    }
  }
  return out;
}

export interface EncryptedChipProfileEnvelope {
  studentCode: string;
  ivHex: string;
  authTagHex: string;
  ciphertext: string; // base64
}

export type DecodedChipProfileResult =
  | {
      isEncrypted: true;
      envelope: EncryptedChipProfileEnvelope;
    }
  | {
      isEncrypted: false;
      legacyProfile: Partial<CardProfileTlvInput>;
    };

const ENCRYPTED_TLV_PREFIX = 'ENC1:';
const ENCRYPTED_CIPHER_CHUNK_SIZE = 240; // max 4 chunks (tags 0x04..0x07) = 960 bytes raw binary

/**
 * Encodes an AES-256-GCM encrypted student profile into TLV v1 (compatible with
 * StudentCardApplet's tags 0x01..0x07 and 1024-byte limit without modifying the applet):
 *   - 0x01: "ENC1:<studentCode>"
 *   - 0x02: 12-byte raw binary IV
 *   - 0x03: 16-byte raw binary AuthTag
 *   - 0x04..0x07: raw binary AES-256-GCM ciphertext split across up to 4 tags (<= 240B each)
 */
export function encodeEncryptedProfileChunks(envelope: EncryptedChipProfileEnvelope): string[] {
  const markerBuf = Buffer.from(`${ENCRYPTED_TLV_PREFIX}${envelope.studentCode.trim()}`, 'utf8');
  const ivBuf = Buffer.from(envelope.ivHex, 'hex');
  const tagBuf = Buffer.from(envelope.authTagHex, 'hex');
  const cipherBuf = Buffer.from(envelope.ciphertext, 'base64');

  if (ivBuf.length !== 12 || tagBuf.length !== 16) {
    throw new AppError('Invalid AES-256-GCM IV or AuthTag length for chip TLV', 400, 'INVALID_PROFILE_TLV');
  }
  if (cipherBuf.length === 0 || cipherBuf.length > ENCRYPTED_CIPHER_CHUNK_SIZE * 4) {
    throw new AppError(
      `Encrypted profile ciphertext (${cipherBuf.length}B) exceeds card capacity (${ENCRYPTED_CIPHER_CHUNK_SIZE * 4}B)`,
      400,
      'PROFILE_TLV_TOO_LARGE'
    );
  }

  const parts: Buffer[] = [
    Buffer.from([0x01]), // TLV schema version 0x01
    Buffer.from([0x01, markerBuf.length]),
    markerBuf,
    Buffer.from([0x02, ivBuf.length]),
    ivBuf,
    Buffer.from([0x03, tagBuf.length]),
    tagBuf,
  ];

  let tagId = 0x04;
  for (let offset = 0; offset < cipherBuf.length; offset += ENCRYPTED_CIPHER_CHUNK_SIZE) {
    const slice = cipherBuf.subarray(
      offset,
      Math.min(offset + ENCRYPTED_CIPHER_CHUNK_SIZE, cipherBuf.length)
    );
    parts.push(Buffer.from([tagId, slice.length]), slice);
    tagId += 1;
  }

  const tlv = Buffer.concat(parts);
  if (tlv.length > PROFILE_TLV_MAX_BYTES) {
    throw new AppError(
      `Encrypted profile TLV (${tlv.length}B) exceeds card limit of ${PROFILE_TLV_MAX_BYTES} bytes`,
      400,
      'PROFILE_TLV_TOO_LARGE'
    );
  }

  const commands: string[] = [];
  for (let offset = 0; offset < tlv.length; offset += PROFILE_CHUNK_SIZE) {
    const chunk = tlv.subarray(offset, Math.min(offset + PROFILE_CHUNK_SIZE, tlv.length));
    const isLast = offset + chunk.length >= tlv.length;
    const cla = isLast ? 0x80 : 0x90;
    commands.push(buildApdu(cla, 0x40, 0x00, 0x00, chunk));
  }
  return commands;
}

/**
 * Decodes raw GET_PROFILE TLV bytes from the chip.
 * Recognizes `ENC1:<studentCode>` encrypted envelopes and falls back to legacy plaintext TLV.
 */
export function decodeEncryptedProfileTlv(raw: Buffer): DecodedChipProfileResult {
  if (raw.length < 3 || raw.readUInt8(0) !== 0x01) {
    return { isEncrypted: false, legacyProfile: {} };
  }

  let marker = '';
  let ivBuf: Buffer | null = null;
  let tagBuf: Buffer | null = null;
  const cipherChunks: Buffer[] = [];

  let pos = 1;
  while (pos + 2 <= raw.length) {
    const tag = raw.readUInt8(pos);
    const len = raw.readUInt8(pos + 1);
    pos += 2;
    if (pos + len > raw.length) break;
    const slice = raw.subarray(pos, pos + len);
    pos += len;

    if (tag === 0x01) {
      marker = slice.toString('utf8');
    } else if (tag === 0x02) {
      ivBuf = Buffer.from(slice);
    } else if (tag === 0x03) {
      tagBuf = Buffer.from(slice);
    } else if (tag >= 0x04 && tag <= 0x07) {
      cipherChunks.push(Buffer.from(slice));
    }
  }

  if (marker.startsWith(ENCRYPTED_TLV_PREFIX) && ivBuf && tagBuf && cipherChunks.length > 0) {
    return {
      isEncrypted: true,
      envelope: {
        studentCode: marker.slice(ENCRYPTED_TLV_PREFIX.length),
        ivHex: ivBuf.toString('hex'),
        authTagHex: tagBuf.toString('hex'),
        ciphertext: Buffer.concat(cipherChunks).toString('base64'),
      },
    };
  }

  return {
    isEncrypted: false,
    legacyProfile: decodeProfileTlv(raw),
  };
}

/** GET_PHOTO_INFO: 80 44 00 00 00 */
export function encodeGetPhotoInfo(): string {
  return buildApdu(0x80, 0x44, 0x00, 0x00, undefined, 0x00);
}

export interface DecodedPhotoInfo {
  photoInitialized: boolean;
  photoLength: number;
}

export function decodePhotoInfo(dataHex: string): DecodedPhotoInfo {
  const buf = Buffer.from(dataHex, 'hex');
  if (buf.length === 0) {
    return { photoInitialized: false, photoLength: 0 };
  }
  if (buf.length === 2) {
    const len = buf.readUInt16BE(0);
    return { photoInitialized: len > 0, photoLength: len };
  }
  if (buf.length >= 3) {
    // Support either [initialized(1B), lenHi, lenLo] or [lenHi, lenLo, ...]
    const first = buf.readUInt8(0);
    if (first === 0 || first === 1) {
      const len = buf.readUInt16BE(1);
      return { photoInitialized: first === 1 && len > 0, photoLength: len };
    }
    const len = buf.readUInt16BE(0);
    return { photoInitialized: len > 0, photoLength: len };
  }
  return { photoInitialized: false, photoLength: 0 };
}

/** READ_PHOTO: 80 43 P1 P2 Le (P1 P2 = 16-bit big-endian offset, Le <= 250) */
export function encodeReadPhotoChunk(offset: number, length = PHOTO_CHUNK_SIZE): string {
  const p1 = (offset >> 8) & 0xff;
  const p2 = offset & 0xff;
  const le = Math.min(Math.max(1, length), PHOTO_CHUNK_SIZE);
  return buildApdu(0x80, 0x43, p1, p2, undefined, le);
}

/** CLEAR_PHOTO: 80 45 00 00 */
export function encodeClearPhoto(): string {
  return buildApdu(0x80, 0x45, 0x00, 0x00);
}

/**
 * Encodes a JPEG photo (<= 15,360 bytes) into WRITE_PHOTO APDU chunks (<= 250B each).
 * P1 P2 = 16-bit big-endian byte offset. Intermediate chunks use CLA=0x90, final chunk uses CLA=0x80.
 */
export function encodeWritePhotoChunks(photoBuffer: Buffer): string[] {
  if (photoBuffer.length === 0 || photoBuffer.length > PHOTO_MAX_BYTES) {
    throw new AppError(
      `Photo size (${photoBuffer.length}B) must be between 1 and ${PHOTO_MAX_BYTES} bytes`,
      400,
      'PHOTO_TOO_LARGE'
    );
  }
  if (photoBuffer.length < 2 || photoBuffer[0] !== 0xff || photoBuffer[1] !== 0xd8) {
    throw new AppError('Photo must be a valid JPEG image (FF D8 header)', 400, 'INVALID_PHOTO_FORMAT');
  }

  const commands: string[] = [];
  for (let offset = 0; offset < photoBuffer.length; offset += PHOTO_CHUNK_SIZE) {
    const chunk = photoBuffer.subarray(
      offset,
      Math.min(offset + PHOTO_CHUNK_SIZE, photoBuffer.length)
    );
    const isLast = offset + chunk.length >= photoBuffer.length;
    const cla = isLast ? 0x80 : 0x90;
    const p1 = (offset >> 8) & 0xff;
    const p2 = offset & 0xff;
    commands.push(buildApdu(cla, 0x42, p1, p2, chunk));
  }
  return commands;
}
