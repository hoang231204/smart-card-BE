import {
  CreationOptional,
  DataTypes,
  ForeignKey,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';
import { Student } from './Student';

export type CardStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'BLOCKED' | 'REVOKED';
export type ProfileSyncStatus = 'SYNCED' | 'OUT_OF_SYNC';
export type SimulatorStatus = 'READY' | 'APPLET_INSTALLED' | 'ACTIVE' | 'TERMINATED';

export class Card extends Model<
  InferAttributes<Card>,
  InferCreationAttributes<Card>
> {
  declare cardId: string;
  declare cardNumber: string;
  declare studentId: ForeignKey<Student['studentId']>;
  declare appletAid: CreationOptional<string>;
  declare publicKeyPem: CreationOptional<string | null>;
  declare publicKeyHex: CreationOptional<string | null>;
  declare lastCounter: CreationOptional<number>;
  declare cardStatus: CreationOptional<CardStatus>;
  declare pinBlocked: CreationOptional<boolean>;
  declare pinAttemptsRemaining: CreationOptional<number>;
  declare mustChangePin: CreationOptional<boolean>;
  declare profileSyncStatus: CreationOptional<ProfileSyncStatus>;
  declare simulatorSessionId: CreationOptional<string | null>;
  declare simulatorStatus: CreationOptional<SimulatorStatus | null>;
  declare sessionExpiresAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Card.init(
  {
    cardId: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      field: 'card_id',
    },
    cardNumber: {
      type: DataTypes.STRING(32),
      allowNull: false,
      unique: true,
      field: 'card_number',
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: 'student_id',
    },
    appletAid: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'A00000000101',
      field: 'applet_aid',
    },
    publicKeyPem: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'public_key_pem',
    },
    publicKeyHex: {
      type: DataTypes.CHAR(130),
      allowNull: true,
      field: 'public_key_hex',
    },
    lastCounter: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
      field: 'last_counter',
    },
    cardStatus: {
      type: DataTypes.ENUM('PENDING', 'ACTIVE', 'SUSPENDED', 'BLOCKED', 'REVOKED'),
      allowNull: false,
      defaultValue: 'PENDING',
      field: 'card_status',
    },
    pinBlocked: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'pin_blocked',
    },
    pinAttemptsRemaining: {
      type: DataTypes.TINYINT.UNSIGNED,
      allowNull: false,
      defaultValue: 3,
      field: 'pin_attempts_remaining',
    },
    mustChangePin: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'must_change_pin',
    },
    profileSyncStatus: {
      type: DataTypes.ENUM('SYNCED', 'OUT_OF_SYNC'),
      allowNull: false,
      defaultValue: 'SYNCED',
      field: 'profile_sync_status',
    },
    simulatorSessionId: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'simulator_session_id',
    },
    simulatorStatus: {
      type: DataTypes.ENUM('READY', 'APPLET_INSTALLED', 'ACTIVE', 'TERMINATED'),
      allowNull: true,
      field: 'simulator_status',
    },
    sessionExpiresAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'session_expires_at',
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'cards',
    timestamps: true,
    indexes: [
      { name: 'idx_cards_student', fields: ['student_id'] },
      { name: 'idx_cards_session', fields: ['simulator_session_id'] },
    ],
  }
);
