import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  DEFAULT_KDF_ITERATIONS,
  decryptProfileWithKey,
  deriveKekFromPin,
  encryptProfileWithKey,
  generateKdfSaltHex,
  generateMasterKey,
  getAdminKek,
  unwrapMasterKeyWithAdminKek,
  unwrapMasterKeyWithPin,
  wrapMasterKeyWithAdminKek,
  wrapMasterKeyWithPin,
  zeroize,
} from '../src/api/v1/utils/aesCrypto';

const TEST_ADMIN_KEK = crypto.randomBytes(32).toString('hex');

test('PBKDF2-HMAC-SHA256 derives deterministic 32-byte KEK for same PIN + salt and distinct KEK for different salts', () => {
  const salt1 = generateKdfSaltHex();
  const salt2 = generateKdfSaltHex();

  assert.equal(salt1.length, 32);
  assert.notEqual(salt1, salt2);

  const kek1a = deriveKekFromPin('123456', salt1, DEFAULT_KDF_ITERATIONS);
  const kek1b = deriveKekFromPin('123456', salt1, DEFAULT_KDF_ITERATIONS);
  const kek2 = deriveKekFromPin('123456', salt2, DEFAULT_KDF_ITERATIONS);
  const kekWrongPin = deriveKekFromPin('654321', salt1, DEFAULT_KDF_ITERATIONS);

  assert.equal(kek1a.length, 32);
  assert.deepEqual(kek1a, kek1b);
  assert.notDeepEqual(kek1a, kek2);
  assert.notDeepEqual(kek1a, kekWrongPin);

  zeroize(kek1a);
  zeroize(kek1b);
  zeroize(kek2);
  zeroize(kekWrongPin);
});

test('Master Key wrap & unwrap with PIN succeeds for right PIN and fails for wrong PIN or wrong studentId AAD', () => {
  const mk = generateMasterKey();
  const studentId = 'CT26000';
  const pin = '123456';

  const pinWrap = wrapMasterKeyWithPin(mk, pin, studentId);
  assert.ok(pinWrap.wrapped.startsWith('v1:'));
  assert.equal(pinWrap.saltHex.length, 32);
  assert.equal(pinWrap.iterations, DEFAULT_KDF_ITERATIONS);

  // Correct PIN + correct studentId
  const unwrapped = unwrapMasterKeyWithPin(
    pinWrap.wrapped,
    pin,
    pinWrap.saltHex,
    pinWrap.iterations,
    studentId
  );
  assert.deepEqual(unwrapped, mk);

  // Wrong PIN must throw
  assert.throws(() => {
    unwrapMasterKeyWithPin(
      pinWrap.wrapped,
      '999999',
      pinWrap.saltHex,
      pinWrap.iterations,
      studentId
    );
  });

  // Wrong studentId AAD must throw (prevents cross-student key swap)
  assert.throws(() => {
    unwrapMasterKeyWithPin(
      pinWrap.wrapped,
      pin,
      pinWrap.saltHex,
      pinWrap.iterations,
      'CT26001'
    );
  });

  zeroize(mk);
  zeroize(unwrapped);
});

test('PIN change re-wraps Master Key without needing to re-encrypt profile ciphertext', () => {
  const mk = generateMasterKey();
  const studentId = 'CT26002';
  const profile = { fullName: 'Nguyễn Văn A', email: 'a@university.edu.vn', className: 'CT7C' };

  // 1. Encrypt profile with MK
  const encryptedProfile = encryptProfileWithKey(profile, mk);

  // 2. Wrap MK with initial PIN 123456
  const initialWrap = wrapMasterKeyWithPin(mk, '123456', studentId);

  // 3. Change PIN 123456 -> 654321: unwrap MK with old PIN, re-wrap with new PIN
  const recoveredMk = unwrapMasterKeyWithPin(
    initialWrap.wrapped,
    '123456',
    initialWrap.saltHex,
    initialWrap.iterations,
    studentId
  );
  const newWrap = wrapMasterKeyWithPin(recoveredMk, '654321', studentId);

  assert.notEqual(newWrap.saltHex, initialWrap.saltHex);
  assert.notEqual(newWrap.wrapped, initialWrap.wrapped);

  // 4. Old PIN cannot unwrap newWrap
  assert.throws(() => {
    unwrapMasterKeyWithPin(
      newWrap.wrapped,
      '123456',
      newWrap.saltHex,
      newWrap.iterations,
      studentId
    );
  });

  // 5. New PIN unwraps MK and decrypts the ORIGINAL untouched profile ciphertext
  const mkAfterChange = unwrapMasterKeyWithPin(
    newWrap.wrapped,
    '654321',
    newWrap.saltHex,
    newWrap.iterations,
    studentId
  );
  const decryptedProfile = decryptProfileWithKey<typeof profile>(encryptedProfile, mkAfterChange);
  assert.deepEqual(decryptedProfile, profile);

  zeroize(mk);
  zeroize(recoveredMk);
  zeroize(mkAfterChange);
});

test('Admin KEK recovers Master Key on forgotten PIN and supports ADMIN_KEK_AES_KEY / PROFILE_AES_KEY fallback', () => {
  const prevAdminKek = process.env.ADMIN_KEK_AES_KEY;
  const prevProfileKey = process.env.PROFILE_AES_KEY;

  try {
    // 1. Test fallback to legacy PROFILE_AES_KEY
    delete process.env.ADMIN_KEK_AES_KEY;
    process.env.PROFILE_AES_KEY = TEST_ADMIN_KEK;
    assert.equal(getAdminKek().toString('hex'), TEST_ADMIN_KEK);

    // 2. Test ADMIN_KEK_AES_KEY takes precedence
    const dedicatedAdminKek = crypto.randomBytes(32).toString('hex');
    process.env.ADMIN_KEK_AES_KEY = dedicatedAdminKek;
    assert.equal(getAdminKek().toString('hex'), dedicatedAdminKek);

    // 3. Dual-wrap: wrap MK with Admin KEK & student PIN, then recover MK via Admin KEK on forgotten PIN
    const mk = generateMasterKey();
    const studentId = 'CT26003';
    const profile = { fullName: 'Trần Thị B', faculty: 'CNTT' };
    const encryptedProfile = encryptProfileWithKey(profile, mk);

    const adminWrapped = wrapMasterKeyWithAdminKek(mk, studentId);

    // Simulate Admin Reset PIN -> recover MK from adminWrapped & wrap with reset PIN '123456'
    const recoveredByAdmin = unwrapMasterKeyWithAdminKek(adminWrapped, studentId);
    assert.deepEqual(recoveredByAdmin, mk);

    const resetPinWrap = wrapMasterKeyWithPin(recoveredByAdmin, '123456', studentId);
    const unwrappedWithResetPin = unwrapMasterKeyWithPin(
      resetPinWrap.wrapped,
      '123456',
      resetPinWrap.saltHex,
      resetPinWrap.iterations,
      studentId
    );
    const decryptedProfile = decryptProfileWithKey<typeof profile>(
      encryptedProfile,
      unwrappedWithResetPin
    );
    assert.deepEqual(decryptedProfile, profile);

    zeroize(mk);
    zeroize(recoveredByAdmin);
    zeroize(unwrappedWithResetPin);
  } finally {
    if (prevAdminKek === undefined) delete process.env.ADMIN_KEK_AES_KEY;
    else process.env.ADMIN_KEK_AES_KEY = prevAdminKek;
    if (prevProfileKey === undefined) delete process.env.PROFILE_AES_KEY;
    else process.env.PROFILE_AES_KEY = prevProfileKey;
  }
});
