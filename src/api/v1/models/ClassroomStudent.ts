import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export class ClassroomStudent extends Model<
  InferAttributes<ClassroomStudent>,
  InferCreationAttributes<ClassroomStudent>
> {
  declare id: CreationOptional<number>;
  declare classroomId: number;
  declare studentCode: string;
  declare fullName: string;
  declare className: CreationOptional<string | null>;
  declare cardNumber: CreationOptional<string | null>;
  declare cardId: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ClassroomStudent.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    classroomId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'classroom_id',
    },
    studentCode: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: 'student_code',
    },
    fullName: {
      type: DataTypes.STRING(150),
      allowNull: false,
      field: 'full_name',
    },
    className: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'class_name',
    },
    cardNumber: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'card_number',
    },
    cardId: {
      type: DataTypes.CHAR(36),
      allowNull: true,
      field: 'card_id',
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
    tableName: 'classroom_students',
    timestamps: true,
  }
);
