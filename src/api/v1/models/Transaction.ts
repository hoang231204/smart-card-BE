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
import { Order } from './Order';
import { Student } from './Student';
import { User } from './User';

export type TransactionType = 'TOP_UP' | 'PAYMENT';
export type VerifyStatus = 'NOT_APPLICABLE' | 'VERIFIED' | 'INVALID_SIGNATURE' | 'REJECTED';

export class Transaction extends Model<
  InferAttributes<Transaction>,
  InferCreationAttributes<Transaction>
> {
  declare id: CreationOptional<number>;
  declare txCode: string;
  declare idempotencyKey: CreationOptional<string | null>;
  declare studentId: ForeignKey<Student['studentId']>;
  declare cardId: ForeignKey<Card['cardId']> | null;
  declare orderId: ForeignKey<Order['id']> | null;
  declare actorUserId: ForeignKey<User['id']>;
  declare txType: TransactionType;
  declare amount: number;
  declare balanceBefore: number;
  declare balanceAfter: number;
  declare cardCounter: number | null;
  declare signatureHex: string | null;
  declare verifyStatus: VerifyStatus;
  declare failureReason: string | null;
  declare createdAt: CreationOptional<Date>;
}

Transaction.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    txCode: {
      type: DataTypes.CHAR(36),
      allowNull: false,
      unique: true,
      field: 'tx_code',
    },
    idempotencyKey: {
      type: DataTypes.STRING(128),
      allowNull: true,
      unique: true,
      field: 'idempotency_key',
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: 'student_id',
    },
    cardId: {
      type: DataTypes.CHAR(36),
      allowNull: true,
      field: 'card_id',
    },
    orderId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'order_id',
    },
    actorUserId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'actor_user_id',
    },
    txType: {
      type: DataTypes.ENUM('TOP_UP', 'PAYMENT'),
      allowNull: false,
      field: 'tx_type',
    },
    amount: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      validate: { min: 1 },
    },
    balanceBefore: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'balance_before',
    },
    balanceAfter: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'balance_after',
    },
    cardCounter: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      field: 'card_counter',
    },
    signatureHex: {
      type: DataTypes.CHAR(128),
      allowNull: true,
      field: 'signature_hex',
    },
    verifyStatus: {
      type: DataTypes.ENUM('NOT_APPLICABLE', 'VERIFIED', 'INVALID_SIGNATURE', 'REJECTED'),
      allowNull: false,
      field: 'verify_status',
    },
    failureReason: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: 'failure_reason',
    },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'transactions',
    timestamps: true,
    updatedAt: false,
    indexes: [
      { unique: true, name: 'uk_card_counter', fields: ['card_id', 'card_counter'] },
      { name: 'idx_tx_student_created', fields: ['student_id', 'created_at'] },
    ],
  }
);
