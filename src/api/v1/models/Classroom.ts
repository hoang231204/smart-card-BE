import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export class Classroom extends Model<
  InferAttributes<Classroom>,
  InferCreationAttributes<Classroom>
> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare room: string;
  declare classDate: string;
  declare startTime: string;
  declare endTime: string;
  declare lateGraceMinutes: CreationOptional<number>;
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
    room: {
      type: DataTypes.STRING(128),
      allowNull: false,
    },
    classDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      field: 'class_date',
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
    lateGraceMinutes: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 10,
      field: 'late_grace_minutes',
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
