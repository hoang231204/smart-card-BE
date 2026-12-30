import {
  CreationOptional,
  DataTypes,
  ForeignKey,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';
import { User } from './User';

export class Student extends Model<
  InferAttributes<Student>,
  InferCreationAttributes<Student>
> {
  declare studentId: string;
  declare userId: ForeignKey<User['id']>;
  declare mkAdminWrapped: CreationOptional<string | null>;
  declare mkPinWrapped: CreationOptional<string | null>;
  declare mkPinSalt: CreationOptional<string | null>;
  declare mkKdfIterations: CreationOptional<number>;
  declare photoBase64: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Student.init(
  {
    studentId: {
      type: DataTypes.STRING(32),
      primaryKey: true,
      field: 'student_id',
    },
    userId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      unique: true,
      field: 'user_id',
    },
    mkAdminWrapped: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'mk_admin_wrapped',
    },
    mkPinWrapped: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'mk_pin_wrapped',
    },
    mkPinSalt: {
      type: DataTypes.CHAR(32),
      allowNull: true,
      field: 'mk_pin_salt',
    },
    mkKdfIterations: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 100000,
      field: 'mk_kdf_iterations',
    },
    photoBase64: {
      type: DataTypes.TEXT('medium'),
      allowNull: true,
      field: 'photo_base64',
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'students',
    timestamps: true,
  }
);
