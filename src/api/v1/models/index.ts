import { sequelize } from '../../../config/database';
import { ApduLog } from './ApduLog';
import { AttendanceSession } from './AttendanceSession';
import { AuditLog } from './AuditLog';
import { Card } from './Card';
import { Classroom } from './Classroom';
import { ClassroomAttendance } from './ClassroomAttendance';
import { ClassroomStudent } from './ClassroomStudent';
import { DepositOrder } from './DepositOrder';
import { Faculty } from './Faculty';
import { InformationStudent } from './InformationStudent';
import { LedgerEntry } from './LedgerEntry';
import { Major } from './Major';
import { Order } from './Order';
import { PaymentChallenge } from './PaymentChallenge';
import { PinResetRequest } from './PinResetRequest';
import { Product } from './Product';
import { ProductCategory } from './ProductCategory';
import { Role } from './Role';
import { Room } from './Room';
import { Student } from './Student';
import { StudentClass } from './StudentClass';
import { SystemSetting } from './SystemSetting';
import { Teacher } from './Teacher';
import { Transaction } from './Transaction';
import { User } from './User';
import { VietqrDeposit } from './VietqrDeposit';
import { Wallet } from './Wallet';

function setupAssociations(): void {
  // Role <-> User (1:N)
  Role.hasMany(User, { foreignKey: 'roleId', as: 'users', onDelete: 'SET NULL' });
  User.belongsTo(Role, { foreignKey: 'roleId', as: 'assignedRole' });

  // User <-> Student (1:1)
  User.hasOne(Student, { foreignKey: 'userId', as: 'studentProfile', onDelete: 'RESTRICT' });
  Student.belongsTo(User, { foreignKey: 'userId', as: 'user' });

  // Student <-> InformationStudent (1:1)
  Student.hasOne(InformationStudent, {
    foreignKey: 'studentId',
    as: 'information',
    constraints: false,
  });
  InformationStudent.belongsTo(Student, {
    foreignKey: 'studentId',
    as: 'student',
    constraints: false,
  });

  // Student <-> Card (1:N)
  Student.hasMany(Card, { foreignKey: 'studentId', as: 'cards', onDelete: 'RESTRICT' });
  Card.belongsTo(Student, { foreignKey: 'studentId', as: 'student' });

  // Student <-> Wallet (1:1)
  Student.hasOne(Wallet, { foreignKey: 'studentId', as: 'wallet', onDelete: 'RESTRICT' });
  Wallet.belongsTo(Student, { foreignKey: 'studentId', as: 'student' });

  // Orders
  User.hasMany(Order, { foreignKey: 'staffId', as: 'createdOrders', onDelete: 'RESTRICT' });
  Order.belongsTo(User, { foreignKey: 'staffId', as: 'staff' });

  Student.hasMany(Order, { foreignKey: 'studentId', as: 'orders', onDelete: 'RESTRICT' });
  Order.belongsTo(Student, { foreignKey: 'studentId', as: 'student' });

  // PaymentChallenge
  Order.hasMany(PaymentChallenge, { foreignKey: 'orderId', as: 'challenges', onDelete: 'RESTRICT' });
  PaymentChallenge.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

  Card.hasMany(PaymentChallenge, { foreignKey: 'cardId', as: 'challenges', onDelete: 'RESTRICT' });
  PaymentChallenge.belongsTo(Card, { foreignKey: 'cardId', as: 'card' });

  // Transactions
  Student.hasMany(Transaction, { foreignKey: 'studentId', as: 'transactions', onDelete: 'RESTRICT' });
  Transaction.belongsTo(Student, { foreignKey: 'studentId', as: 'student' });

  Card.hasMany(Transaction, { foreignKey: 'cardId', as: 'transactions', onDelete: 'RESTRICT' });
  Transaction.belongsTo(Card, { foreignKey: 'cardId', as: 'card' });

  Order.hasMany(Transaction, { foreignKey: 'orderId', as: 'transactions', onDelete: 'RESTRICT' });
  Transaction.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

  User.hasMany(Transaction, { foreignKey: 'actorUserId', as: 'actedTransactions', onDelete: 'RESTRICT' });
  Transaction.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });

  // Ledger entries (immutable double-entry accounting)
  Transaction.hasMany(LedgerEntry, { foreignKey: 'transactionId', as: 'ledgerEntries', onDelete: 'RESTRICT' });
  LedgerEntry.belongsTo(Transaction, { foreignKey: 'transactionId', as: 'transaction' });

  // VNPay Deposit Orders
  Student.hasMany(DepositOrder, { foreignKey: 'studentId', as: 'depositOrders', onDelete: 'RESTRICT' });
  DepositOrder.belongsTo(Student, { foreignKey: 'studentId', as: 'student' });

  Transaction.hasOne(DepositOrder, { foreignKey: 'transactionId', as: 'depositOrder', onDelete: 'SET NULL' });
  DepositOrder.belongsTo(Transaction, { foreignKey: 'transactionId', as: 'transaction' });

  // VietQR + SePay Deposit Orders
  Student.hasMany(VietqrDeposit, { foreignKey: 'studentId', as: 'vietqrDeposits', onDelete: 'RESTRICT' });
  VietqrDeposit.belongsTo(Student, { foreignKey: 'studentId', as: 'student' });

  Transaction.hasOne(VietqrDeposit, { foreignKey: 'transactionId', as: 'vietqrDeposit', onDelete: 'SET NULL' });
  VietqrDeposit.belongsTo(Transaction, { foreignKey: 'transactionId', as: 'transaction' });

  // Classrooms, Roster, Sessions & Attendance
  User.hasOne(Teacher, { foreignKey: 'userId', as: 'teacherProfile', onDelete: 'CASCADE' });
  Teacher.belongsTo(User, { foreignKey: 'userId', as: 'user' });

  Room.hasMany(Classroom, { foreignKey: 'roomId', as: 'classrooms', onDelete: 'SET NULL' });
  Classroom.belongsTo(Room, { foreignKey: 'roomId', as: 'roomInfo' });

  // Faculty -> Major -> StudentClass (3-tier hierarchy)
  Faculty.hasMany(Major, { foreignKey: 'facultyId', as: 'majors', onDelete: 'CASCADE' });
  Major.belongsTo(Faculty, { foreignKey: 'facultyId', as: 'faculty' });

  Major.hasMany(StudentClass, { foreignKey: 'majorId', as: 'classes', onDelete: 'CASCADE' });
  StudentClass.belongsTo(Major, { foreignKey: 'majorId', as: 'major' });

  // ProductCategory (parent-child) -> Product
  ProductCategory.hasMany(ProductCategory, {
    foreignKey: 'parentId',
    as: 'children',
    onDelete: 'SET NULL',
  });
  ProductCategory.belongsTo(ProductCategory, {
    foreignKey: 'parentId',
    as: 'parent',
  });
  ProductCategory.hasMany(Product, {
    foreignKey: 'categoryId',
    as: 'products',
    onDelete: 'RESTRICT',
  });
  Product.belongsTo(ProductCategory, {
    foreignKey: 'categoryId',
    as: 'category',
  });

  User.hasMany(Classroom, { foreignKey: 'teacherId', as: 'classrooms', onDelete: 'RESTRICT' });
  Classroom.belongsTo(User, { foreignKey: 'teacherId', as: 'teacher' });

  Classroom.hasMany(ClassroomStudent, {
    foreignKey: 'classroomId',
    as: 'roster',
    onDelete: 'CASCADE',
  });
  ClassroomStudent.belongsTo(Classroom, { foreignKey: 'classroomId', as: 'classroom' });

  Classroom.hasMany(AttendanceSession, {
    foreignKey: 'classroomId',
    as: 'sessions',
    onDelete: 'CASCADE',
  });
  AttendanceSession.belongsTo(Classroom, { foreignKey: 'classroomId', as: 'classroom' });

  AttendanceSession.hasMany(ClassroomAttendance, {
    foreignKey: 'sessionId',
    as: 'attendances',
    onDelete: 'CASCADE',
  });
  ClassroomAttendance.belongsTo(AttendanceSession, { foreignKey: 'sessionId', as: 'session' });

  Classroom.hasMany(ClassroomAttendance, {
    foreignKey: 'classroomId',
    as: 'attendances',
    onDelete: 'CASCADE',
  });
  ClassroomAttendance.belongsTo(Classroom, { foreignKey: 'classroomId', as: 'classroom' });
}

setupAssociations();

export {
  sequelize,
  Role,
  User,
  Student,
  InformationStudent,
  Card,
  Wallet,
  Order,
  PaymentChallenge,
  PinResetRequest,
  Transaction,
  LedgerEntry,
  DepositOrder,
  VietqrDeposit,
  AuditLog,
  ApduLog,
  Classroom,
  ClassroomStudent,
  AttendanceSession,
  ClassroomAttendance,
  Teacher,
  Room,
  Faculty,
  Major,
  StudentClass,
  ProductCategory,
  Product,
  SystemSetting,
};
