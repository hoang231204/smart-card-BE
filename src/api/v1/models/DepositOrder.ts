import {
  CreationOptional,
  DataTypes,
  ForeignKey,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';
import { Card } from './Card';
import { Student } from './Student';
import { Transaction } from './Transaction';
import { User } from './User';

export type DepositOrderStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';

export class DepositOrder extends Model<
  InferAttributes<DepositOrder>,
  InferCreationAttributes<DepositOrder>
> {
  declare id: CreationOptional<number>;
  declare vnpTxnRef: string;
  declare studentId: ForeignKey<Student['studentId']>;
  declare actorUserId: ForeignKey<User['id']>;
  declare cardId: ForeignKey<Card['cardId']> | null;
  declare amount: number;
  declare status: CreationOptional<DepositOrderStatus>;
  declare orderInfo: string;
  declare ipAddr: string;
  declare vnpCreateDate: string;
  declare vnpExpireDate: string;
  declare expiresAt: Date;
  declare vnpTransactionNo: CreationOptional<string | null>;
  declare vnpBankCode: CreationOptional<string | null>;
  declare vnpPayDate: CreationOptional<string | null>;
  declare vnpResponseCode: CreationOptional<string | null>;
  declare vnpTransactionStatus: CreationOptional<string | null>;
  declare transactionId: CreationOptional<ForeignKey<Transaction['id']> | null>;
  declare rawIpnPayload: CreationOptional<Record<string, unknown> | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

DepositOrder.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    vnpTxnRef: {
      type: DataTypes.STRING(64),
      allowNull: false,
      unique: true,
      field: 'vnp_txn_ref',
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: 'student_id',
    },
    actorUserId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'actor_user_id',
    },
    cardId: {
      type: DataTypes.CHAR(36),
      allowNull: true,
      field: 'card_id',
    },
    amount: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      validate: { min: 1 },
    },
    status: {
      type: DataTypes.ENUM('PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    orderInfo: {
      type: DataTypes.STRING(255),
      allowNull: false,
      field: 'order_info',
    },
    ipAddr: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: 'ip_addr',
    },
    vnpCreateDate: {
      type: DataTypes.STRING(14),
      allowNull: false,
      field: 'vnp_create_date',
    },
    vnpExpireDate: {
      type: DataTypes.STRING(14),
      allowNull: false,
      field: 'vnp_expire_date',
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: 'expires_at',
    },
    vnpTransactionNo: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'vnp_transaction_no',
    },
    vnpBankCode: {
      type: DataTypes.STRING(32),
      allowNull: true,
      field: 'vnp_bank_code',
    },
    vnpPayDate: {
      type: DataTypes.STRING(14),
      allowNull: true,
      field: 'vnp_pay_date',
    },
    vnpResponseCode: {
      type: DataTypes.STRING(16),
      allowNull: true,
      field: 'vnp_response_code',
    },
    vnpTransactionStatus: {
      type: DataTypes.STRING(16),
      allowNull: true,
      field: 'vnp_transaction_status',
    },
    transactionId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'transaction_id',
    },
    rawIpnPayload: {
      type: DataTypes.JSON,
      allowNull: true,
      field: 'raw_ipn_payload',
    },
    createdAt: {
      type: DataTypes.DATE,
      field: 'created_at',
    },
    updatedAt: {
      type: DataTypes.DATE,
      field: 'updated_at',
    },
  },
  {
    sequelize,
    tableName: 'deposit_orders',
    timestamps: true,
    indexes: [
      { unique: true, name: 'uk_deposit_vnp_txn_ref', fields: ['vnp_txn_ref'] },
      { name: 'idx_deposit_student_created', fields: ['student_id', 'created_at'] },
      { name: 'idx_deposit_status_expires', fields: ['status', 'expires_at'] },
    ],
  }
);
