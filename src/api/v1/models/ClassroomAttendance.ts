import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type AttendanceCheckInStatus = 'ON_TIME' | 'LATE' | 'ABSENT' | 'EXCUSED';
export type AttendanceCheckOutStatus = 'CHECKED_OUT' | 'LEFT_EARLY' | 'NOT_CHECKED_OUT' | 'EXCUSED';

export class ClassroomAttendance extends Model<
  InferAttributes<ClassroomAttendance>,
  InferCreationAttributes<ClassroomAttendance>
> {
  declare id: CreationOptional<number>;
  declare classroomId: number;
  declare sessionId: CreationOptional<number | null>;
  declare studentCode: string;
  declare fullName: string;
  declare className: CreationOptional<string | null>;
  declare cardNumber: CreationOptional<string | null>;
  declare cardId: CreationOptional<string | null>;
  declare checkInTime: CreationOptional<string | null>;
  declare checkInStatus: CreationOptional<AttendanceCheckInStatus>;
  declare lateMinutes: CreationOptional<number>;
  declare checkInCounter: CreationOptional<number | null>;
  declare checkInSignatureHex: CreationOptional<string | null>;
  declare checkOutTime: CreationOptional<string | null>;
  declare checkOutStatus: CreationOptional<AttendanceCheckOutStatus>;
  declare checkOutCounter: CreationOptional<number | null>;
  declare checkOutSignatureHex: CreationOptional<string | null>;
  declare completed: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ClassroomAttendance.init(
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
    sessionId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'session_id',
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
    checkInTime: {
      type: DataTypes.STRING(16),
      allowNull: true,
      field: 'check_in_time',
    },
    checkInStatus: {
      type: DataTypes.ENUM('ON_TIME', 'LATE', 'ABSENT', 'EXCUSED'),
      allowNull: false,
      defaultValue: 'ABSENT',
      field: 'check_in_status',
    },
    lateMinutes: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
      field: 'late_minutes',
    },
    checkInCounter: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'check_in_counter',
    },
    checkInSignatureHex: {
      type: DataTypes.CHAR(128),
      allowNull: true,
      field: 'check_in_signature_hex',
    },
    checkOutTime: {
      type: DataTypes.STRING(16),
      allowNull: true,
      field: 'check_out_time',
    },
    checkOutStatus: {
      type: DataTypes.ENUM('CHECKED_OUT', 'LEFT_EARLY', 'NOT_CHECKED_OUT', 'EXCUSED'),
      allowNull: false,
      defaultValue: 'NOT_CHECKED_OUT',
      field: 'check_out_status',
    },
    checkOutCounter: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'check_out_counter',
    },
    checkOutSignatureHex: {
      type: DataTypes.CHAR(128),
      allowNull: true,
      field: 'check_out_signature_hex',
    },
    completed: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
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
    tableName: 'classroom_attendances',
    timestamps: true,
  }
);
