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

export type VietqrDepositStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';

export class VietqrDeposit extends Model<
  InferAttributes<VietqrDeposit>,
  InferCreationAttributes<VietqrDeposit>
> {
  declare id: CreationOptional<number>;
  declare txnRef: string;
  declare studentId: ForeignKey<Student['studentId']>;
  declare actorUserId: ForeignKey<User['id']>;
  declare cardId: ForeignKey<Card['cardId']> | null;
  declare amount: number;
  declare transferContent: string;
  declare bankId: string;
  declare accountNo: string;
  declare accountName: string;
  declare qrUrl: string;
  declare status: CreationOptional<VietqrDepositStatus>;
  declare sepayTxId: CreationOptional<string | null>;
  declare bankReferenceCode: CreationOptional<string | null>;
  declare bankGateway: CreationOptional<string | null>;
  declare paidAmount: CreationOptional<number | null>;
  declare paidAt: CreationOptional<Date | null>;
  declare transactionId: CreationOptional<ForeignKey<Transaction['id']> | null>;
  declare rawWebhookPayload: CreationOptional<Record<string, unknown> | null>;
  declare expiresAt: Date;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

VietqrDeposit.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    txnRef: {
      type: DataTypes.STRING(64),
      allowNull: false,
      unique: true,
      field: 'txn_ref',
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
    transferContent: {
      type: DataTypes.STRING(128),
      allowNull: false,
      field: 'transfer_content',
    },
    bankId: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: 'bank_id',
    },
    accountNo: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: 'account_no',
    },
    accountName: {
      type: DataTypes.STRING(128),
      allowNull: false,
      field: 'account_name',
    },
    qrUrl: {
      type: DataTypes.TEXT,
      allowNull: false,
      field: 'qr_url',
    },
    status: {
      type: DataTypes.ENUM('PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    sepayTxId: {
      type: DataTypes.STRING(64),
      allowNull: true,
      unique: true,
      field: 'sepay_tx_id',
    },
    bankReferenceCode: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'bank_reference_code',
    },
    bankGateway: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'bank_gateway',
    },
    paidAmount: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'paid_amount',
    },
    paidAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'paid_at',
    },
    transactionId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'transaction_id',
    },
    rawWebhookPayload: {
      type: DataTypes.JSON,
      allowNull: true,
      field: 'raw_webhook_payload',
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: 'expires_at',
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
    tableName: 'vietqr_deposits',
    timestamps: true,
    indexes: [
      { unique: true, name: 'uk_vietqr_txn_ref', fields: ['txn_ref'] },
      { name: 'idx_vietqr_student_created', fields: ['student_id', 'created_at'] },
      { name: 'idx_vietqr_status_expires', fields: ['status', 'expires_at'] },
    ],
  }
);
