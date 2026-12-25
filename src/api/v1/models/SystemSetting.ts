import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export class SystemSetting extends Model<
  InferAttributes<SystemSetting>,
  InferCreationAttributes<SystemSetting>
> {
  declare settingKey: string;
  declare settingValue: Record<string, unknown>;
  declare updatedBy: CreationOptional<number | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

SystemSetting.init(
  {
    settingKey: {
      type: DataTypes.STRING(64),
      primaryKey: true,
      allowNull: false,
      field: 'setting_key',
    },
    settingValue: {
      type: DataTypes.JSON,
      allowNull: false,
      field: 'setting_value',
    },
    updatedBy: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'updated_by',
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
    tableName: 'system_settings',
    timestamps: true,
  }
);
