import 'dotenv/config';
import bcrypt from 'bcryptjs';
import {
  sequelize,
  User,
  Student,
  Wallet,
} from '../src/api/v1/models';
import { encryptProfile, decryptProfile } from '../src/api/v1/utils/aesCrypto';

async function seed(): Promise<void> {
  try {
    await sequelize.authenticate();
    console.log('1. Kết nối MySQL thành công.');

    // Tạo toàn bộ các bảng từ Sequelize Models
    await sequelize.sync();
    console.log('2. Đã đồng bộ schema database.');

    // Seed 3 tài khoản theo 3 vai trò: ADMIN, OPERATOR, STUDENT
    const defaultPassHash = await bcrypt.hash('123456', 10);

    const [adminUser] = await User.findOrCreate({
      where: { username: 'admin' },
      defaults: {
        username: 'admin',
        passwordHash: defaultPassHash,
        role: 'ADMIN',
        isActive: true,
      },
    });

    const [operatorUser] = await User.findOrCreate({
      where: { username: 'operator01' },
      defaults: {
        username: 'operator01',
        passwordHash: defaultPassHash,
        role: 'OPERATOR',
        isActive: true,
      },
    });

    const [studentUser] = await User.findOrCreate({
      where: { username: 'sv001' },
      defaults: {
        username: 'sv001',
        passwordHash: defaultPassHash,
        role: 'STUDENT',
        isActive: true,
      },
    });
    console.log(
      `3. Đã seed tài khoản: ${adminUser.username}, ${operatorUser.username}, ${studentUser.username} (mật khẩu: 123456).`
    );

    // Seed hồ sơ sinh viên SV001 mã hóa AES-256-GCM + Ví khởi tạo 0 VND
    const rawProfile = {
      fullName: 'Nguyễn Văn A',
      className: 'CNTT K20',
      faculty: 'CNTT',
    };
    const encrypted = encryptProfile(rawProfile);

    const [student] = await Student.findOrCreate({
      where: { studentId: 'SV001' },
      defaults: {
        studentId: 'SV001',
        userId: studentUser.id,
        profileCiphertext: encrypted.ciphertext,
        profileIv: encrypted.ivHex,
        profileAuthTag: encrypted.authTagHex,
      },
    });

    await Wallet.findOrCreate({
      where: { studentId: student.studentId },
      defaults: { studentId: student.studentId, balance: 0 },
    });

    // Kiểm tra giải mã thử để xác nhận dữ liệu toàn vẹn
    const checkDecrypt = decryptProfile({
      ciphertext: student.profileCiphertext,
      ivHex: student.profileIv,
      authTagHex: student.profileAuthTag,
    });
    console.log('4. Đã seed SV001 & Ví (0 VND). Giải mã kiểm tra:', checkDecrypt);

    process.exit(0);
  } catch (err) {
    console.error('Lỗi khi khởi tạo database:', err);
    process.exit(1);
  }
}

seed();
