import { Transaction } from 'sequelize';
import { InformationStudent, Student } from '../models';
import {
  DEFAULT_KDF_ITERATIONS,
  EncryptedProfilePayload,
  decryptProfileWithKey,
  encryptProfileWithKey,
  generateMasterKey,
  unwrapMasterKeyWithAdminKek,
  unwrapMasterKeyWithPin,
  wrapMasterKeyWithAdminKek,
  wrapMasterKeyWithPin,
  zeroize,
} from '../utils/aesCrypto';

export interface StudentProfilePayload {
  studentCode?: string;
  fullName: string;
  dateOfBirth?: string;
  email?: string;
  phone?: string;
  hometown?: string;
  permanentAddress?: string;
  fatherName?: string;
  fatherPhone?: string;
  motherName?: string;
  motherPhone?: string;
  faculty?: string;
  major?: string;
  className?: string;
  academicYear?: string;
  status?: 'ACTIVE' | 'SUSPENDED' | 'GRADUATED';
  walletStatus?: 'ACTIVE' | 'SUSPENDED';
}

export interface StudentMasterKeyInitFields {
  mkAdminWrapped: string;
  mkKdfIterations: number;
}

/**
 * Generates a fresh 256-bit Master Key (DEK) for a new student and wraps it with ADMIN_KEK_AES_KEY.
 * No encrypted profile is stored in MySQL: admin info lives in `information_student`,
 * while the encrypted profile payload is written onto the Java Card chip on issuance.
 */
export function createStudentMasterKeyFields(studentId: string): StudentMasterKeyInitFields {
  const mk = generateMasterKey();
  try {
    const mkAdminWrapped = wrapMasterKeyWithAdminKek(mk, studentId);
    return {
      mkAdminWrapped,
      mkKdfIterations: DEFAULT_KDF_ITERATIONS,
    };
  } finally {
    zeroize(mk);
  }
}

/**
 * Converts an `InformationStudent` row into a normalized `StudentProfilePayload`.
 */
export function infoRowToProfile(
  info: InformationStudent | null | undefined,
  fallbackStudentId: string
): StudentProfilePayload {
  if (!info) {
    return {
      studentCode: fallbackStudentId,
      fullName: fallbackStudentId,
      dateOfBirth: '',
      email: '',
      phone: '',
      hometown: '',
      permanentAddress: '',
      fatherName: '',
      fatherPhone: '',
      motherName: '',
      motherPhone: '',
      faculty: '',
      major: '',
      className: '',
      academicYear: '',
      status: 'ACTIVE',
      walletStatus: 'ACTIVE',
    };
  }
  return {
    studentCode: info.studentId,
    fullName: info.fullName || info.studentId,
    dateOfBirth: info.dateOfBirth || '',
    email: info.email || '',
    phone: info.phone || '',
    hometown: info.hometown || '',
    permanentAddress: info.permanentAddress || '',
    fatherName: info.fatherName || '',
    fatherPhone: info.fatherPhone || '',
    motherName: info.motherName || '',
    motherPhone: info.motherPhone || '',
    faculty: info.faculty || '',
    major: info.major || '',
    className: info.className || '',
    academicYear: info.academicYear || '',
    status: info.status || 'ACTIVE',
    walletStatus: info.walletStatus || 'ACTIVE',
  };
}

/**
 * Ensures the student has a valid `mkAdminWrapped` and returns the unwrapped 32-byte MK.
 * Caller MUST call `zeroize(mk)` in a `finally` block.
 */
async function ensureAndUnwrapMasterKeyWithAdmin(
  student: Student,
  options?: { transaction?: Transaction }
): Promise<Buffer> {
  if (student.mkAdminWrapped) {
    return unwrapMasterKeyWithAdminKek(student.mkAdminWrapped, student.studentId);
  }

  const mk = generateMasterKey();
  const mkAdminWrapped = wrapMasterKeyWithAdminKek(mk, student.studentId);
  await student.update(
    {
      mkAdminWrapped,
      mkKdfIterations: student.mkKdfIterations || DEFAULT_KDF_ITERATIONS,
    },
    options
  );
  return mk;
}

/**
 * Builds the compact profile object written in encrypted form onto the Java Card chip.
 * Strips empty strings so the JSON fits comfortably inside the 960B chip ciphertext budget.
 */
function buildChipPayloadObject(
  studentId: string,
  profile: StudentProfilePayload
): Record<string, string> {
  const candidates: Array<[string, string | undefined]> = [
    ['studentCode', studentId],
    ['fullName', profile.fullName],
    ['dateOfBirth', profile.dateOfBirth],
    ['email', profile.email],
    ['phone', profile.phone],
    ['hometown', profile.hometown],
    ['permanentAddress', profile.permanentAddress],
    ['fatherName', profile.fatherName],
    ['fatherPhone', profile.fatherPhone],
    ['motherName', profile.motherName],
    ['motherPhone', profile.motherPhone],
    ['faculty', profile.faculty],
    ['major', profile.major],
    ['className', profile.className],
    ['academicYear', profile.academicYear],
  ];

  const obj: Record<string, string> = {};
  for (const [key, val] of candidates) {
    const trimmed = val?.trim();
    if (trimmed) {
      obj[key] = trimmed;
    }
  }
  return obj;
}

/**
 * Encrypts the student's important profile fields with their per-student Master Key (AES-256-GCM)
 * so the ciphertext can be stored directly on the Java Card chip via SET_PROFILE.
 */
export async function encryptCardProfileForChip(
  student: Student,
  profile: StudentProfilePayload,
  options?: { transaction?: Transaction }
): Promise<EncryptedProfilePayload> {
  const mk = await ensureAndUnwrapMasterKeyWithAdmin(student, options);
  try {
    const chipPayload = buildChipPayloadObject(student.studentId, profile);
    return encryptProfileWithKey(chipPayload, mk);
  } finally {
    zeroize(mk);
  }
}

/**
 * Decrypts the AES-256-GCM profile payload read directly from the Java Card chip
 * strictly using the PIN-derived key:
 *   KEK_PIN = PBKDF2-HMAC-SHA256(pin, mk_pin_salt, mk_kdf_iterations, 32B)
 *   -> unwrap(mk_pin_wrapped, KEK_PIN, aad=studentId) -> MK
 *   -> AES-256-GCM decrypt(chipEncryptedPayload, MK) -> StudentProfilePayload
 */
export function decryptCardProfileFromChipWithPin(
  student: Student,
  pin: string,
  chipEncrypted: EncryptedProfilePayload
): StudentProfilePayload {
  if (!student.mkPinWrapped || !student.mkPinSalt) {
    throw new Error('Master key has not been wrapped with card PIN for this student.');
  }

  const mk = unwrapMasterKeyWithPin(
    student.mkPinWrapped,
    pin,
    student.mkPinSalt,
    student.mkKdfIterations || DEFAULT_KDF_ITERATIONS,
    student.studentId
  );
  try {
    return decryptProfileWithKey<StudentProfilePayload>(chipEncrypted, mk);
  } finally {
    zeroize(mk);
  }
}

/**
 * Decrypts the chip's encrypted profile payload using Admin KEK (for Admin "Đọc thẻ" diagnostics).
 */
export function decryptCardProfileFromChipWithAdmin(
  student: Student,
  chipEncrypted: EncryptedProfilePayload
): StudentProfilePayload {
  if (!student.mkAdminWrapped) {
    throw new Error('Admin wrapped master key is missing for this student.');
  }
  const mk = unwrapMasterKeyWithAdminKek(student.mkAdminWrapped, student.studentId);
  try {
    return decryptProfileWithKey<StudentProfilePayload>(chipEncrypted, mk);
  } finally {
    zeroize(mk);
  }
}

/**
 * Wraps the student's Master Key with a KEK derived from `pin` (PBKDF2-HMAC-SHA256).
 * Used during:
 * - Card issuance / retry provisioning / card reissue (initial PIN = 123456)
 * - Admin forgotten-PIN reset (recovers MK from `mkAdminWrapped` and re-wraps with reset PIN)
 */
export async function wrapStudentMasterKeyForPin(
  student: Student,
  pin: string,
  options?: { transaction?: Transaction }
): Promise<void> {
  const mk = await ensureAndUnwrapMasterKeyWithAdmin(student, options);
  try {
    const pinWrap = wrapMasterKeyWithPin(mk, pin, student.studentId);
    await student.update(
      {
        mkPinWrapped: pinWrap.wrapped,
        mkPinSalt: pinWrap.saltHex,
        mkKdfIterations: pinWrap.iterations,
      },
      options
    );
  } finally {
    zeroize(mk);
  }
}

/**
 * Re-wraps the student's Master Key when the student changes their card PIN.
 * Unwraps MK using `oldPin` (PBKDF2) and re-wraps MK using `newPin` + fresh random salt,
 * without needing to re-encrypt or re-write the encrypted data stored on the Java Card chip.
 */
export async function rewrapStudentMasterKeyOnPinChange(
  student: Student,
  oldPin: string,
  newPin: string
): Promise<void> {
  if (!student.mkPinWrapped || !student.mkPinSalt) {
    await wrapStudentMasterKeyForPin(student, newPin);
    return;
  }

  let mk: Buffer | null = null;
  try {
    try {
      mk = unwrapMasterKeyWithPin(
        student.mkPinWrapped,
        oldPin,
        student.mkPinSalt,
        student.mkKdfIterations || DEFAULT_KDF_ITERATIONS,
        student.studentId
      );
    } catch {
      if (!student.mkAdminWrapped) {
        await wrapStudentMasterKeyForPin(student, newPin);
        return;
      }
      mk = unwrapMasterKeyWithAdminKek(student.mkAdminWrapped, student.studentId);
    }

    const pinWrap = wrapMasterKeyWithPin(mk, newPin, student.studentId);
    await student.update({
      mkPinWrapped: pinWrap.wrapped,
      mkPinSalt: pinWrap.saltHex,
      mkKdfIterations: pinWrap.iterations,
    });
  } finally {
    zeroize(mk);
  }
}
