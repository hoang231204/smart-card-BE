import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type PinResetRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export class PinResetRequest extends Model<
  InferAttributes<PinResetRequest>,
  InferCreationAttributes<PinResetRequest>
> {
  declare id: CreationOptional<number>;
  declare studentId: string;
  declare cardId: string;
  declare cardNumber: CreationOptional<string>;
  declare reason: CreationOptional<string>;
  declare status: CreationOptional<PinResetRequestStatus>;
  declare adminNote: CreationOptional<string | null>;
  declare processedBy: CreationOptional<number | null>;
  declare processedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

PinResetRequest.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: 'student_id',
    },
    cardId: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: 'card_id',
    },
    cardNumber: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: '',
      field: 'card_number',
    },
    reason: {
      type: DataTypes.STRING(255),
      allowNull: false,
      defaultValue: '',
    },
    status: {
      type: DataTypes.ENUM('PENDING', 'APPROVED', 'REJECTED'),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    adminNote: {
      type: DataTypes.STRING(255),
      allowNull: true,
      defaultValue: null,
      field: 'admin_note',
    },
    processedBy: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      defaultValue: null,
      field: 'processed_by',
    },
    processedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      defaultValue: null,
      field: 'processed_at',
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
    tableName: 'pin_reset_requests',
    timestamps: true,
  }
);
