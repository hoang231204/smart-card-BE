import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type StudentClassStatus = 'ACTIVE' | 'LOCKED';

export class StudentClass extends Model<
  InferAttributes<StudentClass>,
  InferCreationAttributes<StudentClass>
> {
  declare id: CreationOptional<number>;
  declare majorId: number;
  declare name: string;
  declare status: CreationOptional<StudentClassStatus>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

StudentClass.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    majorId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'major_id',
    },
    name: {
      type: DataTypes.STRING(100),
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
    tableName: 'student_classes',
    timestamps: true,
  }
);
