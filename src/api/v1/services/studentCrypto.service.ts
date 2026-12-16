import { Transaction } from 'sequelize';
import { Student } from '../models';
import {
  DEFAULT_KDF_ITERATIONS,
  decryptProfile,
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
  fullName: string;
  dateOfBirth?: string;
  email?: string;
  phone?: string;
  hometown?: string;
  permanentAddress?: string;
  fatherName?: string;
  motherName?: string;
  faculty?: string;
  major?: string;
  className?: string;
  academicYear?: string;
  status?: 'ACTIVE' | 'SUSPENDED' | 'GRADUATED';
  walletStatus?: 'ACTIVE' | 'SUSPENDED';
}

export interface EncryptedStudentCreateFields {
  profileCiphertext: string;
  profileIv: string;
  profileAuthTag: string;
  mkAdminWrapped: string;
  mkKdfIterations: number;
}

export interface EncryptedStudentUpdateFields {
  profileCiphertext: string;
  profileIv: string;
  profileAuthTag: string;
  mkAdminWrapped?: string;
  mkKdfIterations?: number;
}

/**
 * Encrypts a newly created student's profile with a fresh per-student random 256-bit Master Key (DEK),
 * and wraps that Master Key with the Admin KEK.
 * (`mk_pin_wrapped` will be populated when the student's card is issued with an initial PIN.)
 */
export function encryptNewStudentProfile(
  studentId: string,
  profile: StudentProfilePayload
): EncryptedStudentCreateFields {
  const mk = generateMasterKey();
  try {
    const encrypted = encryptProfileWithKey(profile, mk);
    const mkAdminWrapped = wrapMasterKeyWithAdminKek(mk, studentId);
    return {
      profileCiphertext: encrypted.ciphertext,
      profileIv: encrypted.ivHex,
      profileAuthTag: encrypted.authTagHex,
      mkAdminWrapped,
      mkKdfIterations: DEFAULT_KDF_ITERATIONS,
    };
  } finally {
    zeroize(mk);
  }
}

/**
 * Decrypts a student's profile using the Admin KEK path (for admin portal / internal flows).
 * Supports both 2-layer wrapped records (`mkAdminWrapped != null`) and legacy direct-encrypted records.
 */
export function decryptStudentProfileWithAdmin(student: Student): StudentProfilePayload {
  const payload = {
    ciphertext: student.profileCiphertext,
    ivHex: student.profileIv,
    authTagHex: student.profileAuthTag,
  };

  if (student.mkAdminWrapped) {
    const mk = unwrapMasterKeyWithAdminKek(student.mkAdminWrapped, student.studentId);
    try {
      return decryptProfileWithKey<StudentProfilePayload>(payload, mk);
    } finally {
      zeroize(mk);
    }
  }

  return decryptProfile<StudentProfilePayload>(payload);
}

/**
 * Decrypts a student's profile strictly via PIN-derived KEK:
 * KEK_PIN = PBKDF2-HMAC-SHA256(pin, mk_pin_salt, mk_kdf_iterations, 32B)
 * -> unwrap(mk_pin_wrapped, KEK_PIN, aad=studentId) -> MK
 * -> AES-256-GCM decrypt(profileCiphertext, MK) -> profile
 */
export function decryptStudentProfileWithPin(
  student: Student,
  pin: string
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
    return decryptProfileWithKey<StudentProfilePayload>(
      {
        ciphertext: student.profileCiphertext,
        ivHex: student.profileIv,
        authTagHex: student.profileAuthTag,
      },
      mk
    );
  } finally {
    zeroize(mk);
  }
}

/**
 * Prepares encrypted DB fields when updating a student's profile.
 * Reuses the student's existing Master Key (DEK) so `mkPinWrapped` remains valid without requiring the PIN.
 * Seamlessly upgrades legacy records (where `mkAdminWrapped` is null) to 2-layer wrapping.
 */
export function prepareProfileUpdateFields(
  student: Student,
  updatedProfile: StudentProfilePayload
): EncryptedStudentUpdateFields {
  if (student.mkAdminWrapped) {
    const mk = unwrapMasterKeyWithAdminKek(student.mkAdminWrapped, student.studentId);
    try {
      const encrypted = encryptProfileWithKey(updatedProfile, mk);
      return {
        profileCiphertext: encrypted.ciphertext,
        profileIv: encrypted.ivHex,
        profileAuthTag: encrypted.authTagHex,
      };
    } finally {
      zeroize(mk);
    }
  }

  // Legacy student record: upgrade to per-student Master Key + Admin KEK wrap
  const mk = generateMasterKey();
  try {
    const encrypted = encryptProfileWithKey(updatedProfile, mk);
    const mkAdminWrapped = wrapMasterKeyWithAdminKek(mk, student.studentId);
    return {
      profileCiphertext: encrypted.ciphertext,
      profileIv: encrypted.ivHex,
      profileAuthTag: encrypted.authTagHex,
      mkAdminWrapped,
      mkKdfIterations: DEFAULT_KDF_ITERATIONS,
    };
  } finally {
    zeroize(mk);
  }
}

/**
 * Wraps the student's Master Key with a KEK derived from `pin` (PBKDF2-HMAC-SHA256).
 * Used during:
 * - Card issuance / retry provisioning / card reissue (initial PIN = 123456)
 * - Admin forgotten-PIN reset (recovers MK from `mkAdminWrapped` and re-wraps with reset PIN)
 * - Lazy upgrade for legacy cards issued before KDF key wrapping was enabled
 */
export async function wrapStudentMasterKeyForPin(
  student: Student,
  pin: string,
  options?: { transaction?: Transaction }
): Promise<void> {
  if (student.mkAdminWrapped) {
    const mk = unwrapMasterKeyWithAdminKek(student.mkAdminWrapped, student.studentId);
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
      return;
    } finally {
      zeroize(mk);
    }
  }

  // Legacy student record without mkAdminWrapped: decrypt legacy profile and upgrade to 2-layer wrapping
  const profile = decryptStudentProfileWithAdmin(student);
  const mk = generateMasterKey();
  try {
    const encrypted = encryptProfileWithKey(profile, mk);
    const mkAdminWrapped = wrapMasterKeyWithAdminKek(mk, student.studentId);
    const pinWrap = wrapMasterKeyWithPin(mk, pin, student.studentId);
    await student.update(
      {
        profileCiphertext: encrypted.ciphertext,
        profileIv: encrypted.ivHex,
        profileAuthTag: encrypted.authTagHex,
        mkAdminWrapped,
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
 * without needing to re-encrypt `profileCiphertext`.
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
      // Fallback to Admin KEK recovery if mkPinWrapped was out of sync with chip PIN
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
