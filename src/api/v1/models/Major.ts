import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type MajorStatus = 'ACTIVE' | 'LOCKED';

export class Major extends Model<
  InferAttributes<Major>,
  InferCreationAttributes<Major>
> {
  declare id: CreationOptional<number>;
  declare facultyId: number;
  declare name: string;
  declare status: CreationOptional<MajorStatus>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Major.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    facultyId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'faculty_id',
    },
    name: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('ACTIVE', 'LOCKED'),
      allowNull: false,
      defaultValue: 'ACTIVE',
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
    tableName: 'majors',
    timestamps: true,
  }
);
