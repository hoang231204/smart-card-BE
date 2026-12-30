import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type StudentAccountStatus = 'ACTIVE' | 'SUSPENDED' | 'GRADUATED';
export type StudentWalletStatus = 'ACTIVE' | 'SUSPENDED';

export class InformationStudent extends Model<
  InferAttributes<InformationStudent>,
  InferCreationAttributes<InformationStudent>
> {
  declare studentId: string;
  declare fullName: string;
  declare dateOfBirth: CreationOptional<string>;
  declare email: CreationOptional<string>;
  declare phone: CreationOptional<string>;
  declare hometown: CreationOptional<string>;
  declare permanentAddress: CreationOptional<string>;
  declare fatherName: CreationOptional<string>;
  declare fatherPhone: CreationOptional<string>;
  declare motherName: CreationOptional<string>;
  declare motherPhone: CreationOptional<string>;
  declare faculty: CreationOptional<string>;
  declare major: CreationOptional<string>;
  declare className: CreationOptional<string>;
  declare academicYear: CreationOptional<string>;
  declare status: CreationOptional<StudentAccountStatus>;
  declare walletStatus: CreationOptional<StudentWalletStatus>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

InformationStudent.init(
  {
    studentId: {
      type: DataTypes.STRING(32),
      primaryKey: true,
      allowNull: false,
      field: 'student_id',
    },
    fullName: {
      type: DataTypes.STRING(150),
      allowNull: false,
      defaultValue: '',
      field: 'full_name',
    },
    dateOfBirth: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: '',
      field: 'date_of_birth',
    },
    email: {
      type: DataTypes.STRING(150),
      allowNull: false,
      defaultValue: '',
    },
    phone: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: '',
    },
    hometown: {
      type: DataTypes.STRING(200),
      allowNull: false,
      defaultValue: '',
    },
    permanentAddress: {
      type: DataTypes.STRING(255),
      allowNull: false,
      defaultValue: '',
      field: 'permanent_address',
    },
    fatherName: {
      type: DataTypes.STRING(150),
      allowNull: false,
      defaultValue: '',
      field: 'father_name',
    },
    fatherPhone: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: '',
      field: 'father_phone',
    },
    motherName: {
      type: DataTypes.STRING(150),
      allowNull: false,
      defaultValue: '',
      field: 'mother_name',
    },
    motherPhone: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: '',
      field: 'mother_phone',
    },
    faculty: {
      type: DataTypes.STRING(150),
      allowNull: false,
      defaultValue: '',
    },
    major: {
      type: DataTypes.STRING(150),
      allowNull: false,
      defaultValue: '',
    },
    className: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: '',
      field: 'class_name',
    },
    academicYear: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: '',
      field: 'academic_year',
    },
    status: {
      type: DataTypes.ENUM('ACTIVE', 'SUSPENDED', 'GRADUATED'),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    walletStatus: {
      type: DataTypes.ENUM('ACTIVE', 'SUSPENDED'),
      allowNull: false,
      defaultValue: 'ACTIVE',
      field: 'wallet_status',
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
    tableName: 'information_student',
    timestamps: true,
  }
);
