import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type AttendanceSessionStatus = 'ACTIVE' | 'LOCKED';

export class AttendanceSession extends Model<
  InferAttributes<AttendanceSession>,
  InferCreationAttributes<AttendanceSession>
> {
  declare id: CreationOptional<number>;
  declare classroomId: number;
  declare title: string;
  declare status: CreationOptional<AttendanceSessionStatus>;
  declare room: string;
  declare sessionDate: string;
  declare startTime: string;
  declare endTime: string;
  declare checkInEarlyMinutes: CreationOptional<number>;
  declare lateGraceMinutes: CreationOptional<number>;
  declare checkOutEarlyMinutes: CreationOptional<number>;
  declare checkOutLateMinutes: CreationOptional<number>;
  declare enforceTimeWindow: CreationOptional<boolean>;
  declare createdBy: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

AttendanceSession.init(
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
    title: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('ACTIVE', 'LOCKED'),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    room: {
      type: DataTypes.STRING(128),
      allowNull: false,
    },
    sessionDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      field: 'session_date',
    },
    startTime: {
      type: DataTypes.STRING(8),
      allowNull: false,
      field: 'start_time',
    },
    endTime: {
      type: DataTypes.STRING(8),
      allowNull: false,
      field: 'end_time',
    },
    checkInEarlyMinutes: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 15,
      field: 'check_in_early_minutes',
    },
    lateGraceMinutes: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 15,
      field: 'late_grace_minutes',
    },
    checkOutEarlyMinutes: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 45,
      field: 'check_out_early_minutes',
    },
    checkOutLateMinutes: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 15,
      field: 'check_out_late_minutes',
    },
    enforceTimeWindow: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'enforce_time_window',
    },
    createdBy: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'created_by',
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
    tableName: 'attendance_sessions',
    timestamps: true,
  }
);
