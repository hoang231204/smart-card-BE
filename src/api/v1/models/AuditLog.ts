import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';

export type AuditSeverity = 'INFO' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type AuditResult = 'SUCCESS' | 'FAILED';

export class AuditLog extends Model<
  InferAttributes<AuditLog>,
  InferCreationAttributes<AuditLog>
> {
  declare id: CreationOptional<number>;
  declare actorUserId: number | null;
  declare actorUsername: string | null;
  declare actorRole: string | null;
  declare action: string;
  declare severity: CreationOptional<AuditSeverity>;
  declare studentId: string | null;
  declare cardId: string | null;
  declare result: CreationOptional<AuditResult>;
  declare correlationId: string | null;
  declare ipAddr: string | null;
  declare description: string;
  declare metadata: Record<string, unknown> | null;
  declare createdAt: CreationOptional<Date>;
}

AuditLog.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    actorUserId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'actor_user_id',
    },
    actorUsername: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'actor_username',
    },
    actorRole: {
      type: DataTypes.STRING(32),
      allowNull: true,
      field: 'actor_role',
    },
    action: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    severity: {
      type: DataTypes.ENUM('INFO', 'MEDIUM', 'HIGH', 'CRITICAL'),
      allowNull: false,
      defaultValue: 'INFO',
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: true,
      field: 'student_id',
    },
    cardId: {
      type: DataTypes.CHAR(36),
      allowNull: true,
      field: 'card_id',
    },
    result: {
      type: DataTypes.ENUM('SUCCESS', 'FAILED'),
      allowNull: false,
      defaultValue: 'SUCCESS',
    },
    correlationId: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'correlation_id',
    },
    ipAddr: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'ip_addr',
    },
    description: {
      type: DataTypes.STRING(500),
      allowNull: false,
    },
    metadata: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      field: 'created_at',
    },
  },
  {
    sequelize,
    tableName: 'audit_logs',
    timestamps: true,
    updatedAt: false,
    indexes: [
      { name: 'idx_audit_action_created', fields: ['action', 'created_at'] },
      { name: 'idx_audit_student_created', fields: ['student_id', 'created_at'] },
      { name: 'idx_audit_card_created', fields: ['card_id', 'created_at'] },
      { name: 'idx_audit_severity_created', fields: ['severity', 'created_at'] },
    ],
  }
);
