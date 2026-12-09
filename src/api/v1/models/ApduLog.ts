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

export class ApduLog extends Model<
  InferAttributes<ApduLog>,
  InferCreationAttributes<ApduLog>
> {
  declare id: CreationOptional<number>;
  declare sessionId: string;
  declare cardId: ForeignKey<Card['cardId']> | null;
  declare commandName: string;
  declare commandHexMasked: string;
  declare statusWord: string;
  declare executionTimeMs: number | null;
  declare createdAt: CreationOptional<Date>;
}

ApduLog.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    sessionId: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: 'session_id',
    },
    cardId: {
      type: DataTypes.CHAR(36),
      allowNull: true,
      field: 'card_id',
    },
    commandName: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: 'command_name',
    },
    commandHexMasked: {
      type: DataTypes.STRING(512),
      allowNull: false,
      field: 'command_hex_masked',
    },
    statusWord: {
      type: DataTypes.CHAR(4),
      allowNull: false,
      field: 'status_word',
    },
    executionTimeMs: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      field: 'execution_time_ms',
    },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'apdu_logs',
    timestamps: true,
    updatedAt: false,
    indexes: [{ name: 'idx_apdu_session', fields: ['session_id', 'created_at'] }],
  }
);
