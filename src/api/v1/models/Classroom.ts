import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type ClassroomStatus = 'ACTIVE' | 'LOCKED';

export class Classroom extends Model<
  InferAttributes<Classroom>,
  InferCreationAttributes<Classroom>
> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare status: CreationOptional<ClassroomStatus>;
  declare roomId: CreationOptional<number | null>;
  declare room: CreationOptional<string | null>;
  declare classDate: CreationOptional<string | null>;
  declare startTime: CreationOptional<string | null>;
  declare endTime: CreationOptional<string | null>;
  declare checkInEarlyMinutes: CreationOptional<number>;
  declare lateGraceMinutes: CreationOptional<number>;
  declare checkOutEarlyMinutes: CreationOptional<number>;
  declare checkOutLateMinutes: CreationOptional<number>;
  declare totalSessions: CreationOptional<number>;
  declare maxExcusedAbsences: CreationOptional<number>;
  declare teacherId: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Classroom.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('ACTIVE', 'LOCKED'),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    roomId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'room_id',
    },
    room: {
      type: DataTypes.STRING(128),
      allowNull: true,
    },
    classDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'class_date',
    },
    startTime: {
      type: DataTypes.STRING(8),
      allowNull: true,
      field: 'start_time',
    },
    endTime: {
      type: DataTypes.STRING(8),
      allowNull: true,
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
    totalSessions: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 10,
      field: 'total_sessions',
    },
    maxExcusedAbsences: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 2,
      field: 'max_excused_absences',
    },
    teacherId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'teacher_id',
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
    tableName: 'classrooms',
    timestamps: true,
  }
);
