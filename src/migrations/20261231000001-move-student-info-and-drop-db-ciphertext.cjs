'use strict';

const crypto = require('crypto');

function getAdminKekBuffer() {
  const raw = (process.env.ADMIN_KEK_AES_KEY || process.env.PROFILE_AES_KEY || '').trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  const b64 = Buffer.from(raw, 'base64');
  if (b64.length === 32) return b64;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

function decryptGcm(ciphertextB64, ivHex, authTagHex, key, aad) {
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(authTagHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, 'base64')),
    decipher.final(),
  ]);
  return plain;
}

function tryDecryptExistingStudent(row, adminKek) {
  if (!adminKek || !row.profile_ciphertext || !row.profile_iv || !row.profile_auth_tag) {
    return null;
  }
  try {
    let dataKey = adminKek;
    if (row.mk_admin_wrapped && typeof row.mk_admin_wrapped === 'string') {
      const parts = row.mk_admin_wrapped.split(':');
      if (parts.length === 4 && parts[0] === 'v1') {
        dataKey = decryptGcm(parts[3], parts[1], parts[2], adminKek, row.student_id);
      }
    }
    const plainBuf = decryptGcm(
      row.profile_ciphertext,
      row.profile_iv,
      row.profile_auth_tag,
      dataKey,
      null
    );
    return JSON.parse(plainBuf.toString('utf8'));
  } catch {
    return null;
  }
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(Object.values(t)[0]).toLowerCase()
    );

    if (!normalizedTables.includes('information_student')) {
      await queryInterface.createTable('information_student', {
        student_id: {
          type: Sequelize.STRING(32),
          primaryKey: true,
          allowNull: false,
        },
        full_name: {
          type: Sequelize.STRING(150),
          allowNull: false,
          defaultValue: '',
        },
        date_of_birth: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        email: {
          type: Sequelize.STRING(150),
          allowNull: false,
          defaultValue: '',
        },
        phone: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        hometown: {
          type: Sequelize.STRING(200),
          allowNull: false,
          defaultValue: '',
        },
        permanent_address: {
          type: Sequelize.STRING(255),
          allowNull: false,
          defaultValue: '',
        },
        father_name: {
          type: Sequelize.STRING(150),
          allowNull: false,
          defaultValue: '',
        },
        father_phone: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        mother_name: {
          type: Sequelize.STRING(150),
          allowNull: false,
          defaultValue: '',
        },
        mother_phone: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        faculty: {
          type: Sequelize.STRING(150),
          allowNull: false,
          defaultValue: '',
        },
        major: {
          type: Sequelize.STRING(150),
          allowNull: false,
          defaultValue: '',
        },
        class_name: {
          type: Sequelize.STRING(100),
          allowNull: false,
          defaultValue: '',
        },
        academic_year: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        status: {
          type: Sequelize.ENUM('ACTIVE', 'SUSPENDED', 'GRADUATED'),
          allowNull: false,
          defaultValue: 'ACTIVE',
        },
        wallet_status: {
          type: Sequelize.ENUM('ACTIVE', 'SUSPENDED'),
          allowNull: false,
          defaultValue: 'ACTIVE',
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
        },
      });
    }

    // Backfill existing student profiles into information_student before dropping ciphertext columns
    const studentsDesc = await queryInterface.describeTable('students');
    if (studentsDesc.profile_ciphertext) {
      const [rows] = await queryInterface.sequelize.query(
        'SELECT student_id, profile_ciphertext, profile_iv, profile_auth_tag, mk_admin_wrapped, created_at, updated_at FROM students'
      );
      const adminKek = getAdminKekBuffer();
      const now = new Date();

      for (const row of Array.isArray(rows) ? rows : []) {
        const decrypted = tryDecryptExistingStudent(row, adminKek) || {};
        const status =
          decrypted.status === 'SUSPENDED' || decrypted.status === 'GRADUATED'
            ? decrypted.status
            : 'ACTIVE';
        const walletStatus = decrypted.walletStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';

        await queryInterface.sequelize.query(
          `INSERT IGNORE INTO information_student
            (student_id, full_name, date_of_birth, email, phone, hometown, permanent_address,
             father_name, father_phone, mother_name, mother_phone,
             faculty, major, class_name, academic_year, status, wallet_status, created_at, updated_at)
           VALUES
            (:studentId, :fullName, :dateOfBirth, :email, :phone, :hometown, :permanentAddress,
             :fatherName, :fatherPhone, :motherName, :motherPhone,
             :faculty, :major, :className, :academicYear, :status, :walletStatus, :createdAt, :updatedAt)`,
          {
            replacements: {
              studentId: row.student_id,
              fullName: String(decrypted.fullName || row.student_id).slice(0, 150),
              dateOfBirth: String(decrypted.dateOfBirth || '').slice(0, 32),
              email: String(decrypted.email || '').slice(0, 150),
              phone: String(decrypted.phone || '').slice(0, 32),
              hometown: String(decrypted.hometown || '').slice(0, 200),
              permanentAddress: String(decrypted.permanentAddress || '').slice(0, 255),
              fatherName: String(decrypted.fatherName || '').slice(0, 150),
              fatherPhone: String(decrypted.fatherPhone || '').slice(0, 32),
              motherName: String(decrypted.motherName || '').slice(0, 150),
              motherPhone: String(decrypted.motherPhone || '').slice(0, 32),
              faculty: String(decrypted.faculty || '').slice(0, 150),
              major: String(decrypted.major || '').slice(0, 150),
              className: String(decrypted.className || '').slice(0, 100),
              academicYear: String(decrypted.academicYear || '').slice(0, 32),
              status,
              walletStatus,
              createdAt: row.created_at || now,
              updatedAt: row.updated_at || now,
            },
          }
        );
      }

      // Drop encrypted profile columns from students (encrypted profile now lives on the Java Card chip)
      if (studentsDesc.profile_ciphertext) {
        await queryInterface.removeColumn('students', 'profile_ciphertext');
      }
      if (studentsDesc.profile_iv) {
        await queryInterface.removeColumn('students', 'profile_iv');
      }
      if (studentsDesc.profile_auth_tag) {
        await queryInterface.removeColumn('students', 'profile_auth_tag');
      }
    }
  },

  async down(queryInterface, Sequelize) {
    const studentsDesc = await queryInterface.describeTable('students');
    if (!studentsDesc.profile_ciphertext) {
      await queryInterface.addColumn('students', 'profile_ciphertext', {
        type: Sequelize.TEXT,
        allowNull: false,
        defaultValue: '',
      });
    }
    if (!studentsDesc.profile_iv) {
      await queryInterface.addColumn('students', 'profile_iv', {
        type: Sequelize.CHAR(24),
        allowNull: false,
        defaultValue: '000000000000000000000000',
      });
    }
    if (!studentsDesc.profile_auth_tag) {
      await queryInterface.addColumn('students', 'profile_auth_tag', {
        type: Sequelize.CHAR(32),
        allowNull: false,
        defaultValue: '00000000000000000000000000000000',
      });
    }
    await queryInterface.dropTable('information_student');
  },
};
