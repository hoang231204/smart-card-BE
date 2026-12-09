import {
  CreationOptional,
  DataTypes,
  ForeignKey,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';
import { Student } from './Student';

export class Wallet extends Model<
  InferAttributes<Wallet>,
  InferCreationAttributes<Wallet>
> {
  declare id: CreationOptional<number>;
  declare studentId: ForeignKey<Student['studentId']>;
  declare balance: CreationOptional<number>;
  declare updatedAt: CreationOptional<Date>;
}

Wallet.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: false,
      unique: true,
      field: 'student_id',
    },
    balance: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
    },
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'wallets',
    timestamps: true,
    createdAt: false,
  }
);
