import {
  CreationOptional,
  DataTypes,
  ForeignKey,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';
import { Transaction } from './Transaction';

export type LedgerAccountType = 'SYSTEM_CASH' | 'STUDENT_WALLET' | 'MERCHANT_REVENUE';
export type LedgerEntryType = 'DEBIT' | 'CREDIT';

export class LedgerEntry extends Model<
  InferAttributes<LedgerEntry>,
  InferCreationAttributes<LedgerEntry>
> {
  declare id: CreationOptional<number>;
  declare transactionId: ForeignKey<Transaction['id']>;
  declare accountType: LedgerAccountType;
  declare studentId: string | null;
  declare entryType: LedgerEntryType;
  declare amount: number;
  declare balanceAfter: number | null;
  declare createdAt: CreationOptional<Date>;
}

LedgerEntry.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    transactionId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'transaction_id',
    },
    accountType: {
      type: DataTypes.ENUM('SYSTEM_CASH', 'STUDENT_WALLET', 'MERCHANT_REVENUE'),
      allowNull: false,
      field: 'account_type',
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: true,
      field: 'student_id',
    },
    entryType: {
      type: DataTypes.ENUM('DEBIT', 'CREDIT'),
      allowNull: false,
      field: 'entry_type',
    },
    amount: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      validate: { min: 1 },
    },
    balanceAfter: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'balance_after',
    },
    createdAt: {
      type: DataTypes.DATE,
      field: 'created_at',
    },
  },
  {
    sequelize,
    tableName: 'ledger_entries',
    timestamps: true,
    updatedAt: false,
    indexes: [
      { name: 'idx_ledger_tx', fields: ['transaction_id'] },
      { name: 'idx_ledger_student_created', fields: ['student_id', 'created_at'] },
    ],
  }
);
