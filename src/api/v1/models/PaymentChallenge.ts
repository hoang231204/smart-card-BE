import {
  CreationOptional,
  DataTypes,
  ForeignKey,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../../../config/database';
import { Card } from './Card';
import { Order } from './Order';

export type ChallengeStatus = 'PENDING' | 'USED' | 'EXPIRED' | 'REJECTED';

export class PaymentChallenge extends Model<
  InferAttributes<PaymentChallenge>,
  InferCreationAttributes<PaymentChallenge>
> {
  declare paymentId: string;
  declare orderId: ForeignKey<Order['id']>;
  declare cardId: ForeignKey<Card['cardId']>;
  declare amount: number;
  declare currency: CreationOptional<string>;
  declare merchantHashHex: string;
  declare challengeHex: string;
  declare rawPayloadHex: string;
  declare expiresAtUnix: number;
  declare status: CreationOptional<ChallengeStatus>;
  declare createdAt: CreationOptional<Date>;
}

PaymentChallenge.init(
  {
    paymentId: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      field: 'payment_id',
    },
    orderId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'order_id',
    },
    cardId: {
      type: DataTypes.CHAR(36),
      allowNull: false,
      field: 'card_id',
    },
    amount: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
    },
    currency: {
      type: DataTypes.CHAR(3),
      allowNull: false,
      defaultValue: 'VND',
    },
    merchantHashHex: {
      type: DataTypes.CHAR(64),
      allowNull: false,
      field: 'merchant_hash_hex',
    },
    challengeHex: {
      type: DataTypes.CHAR(64),
      allowNull: false,
      unique: true,
      field: 'challenge_hex',
    },
    rawPayloadHex: {
      type: DataTypes.CHAR(232),
      allowNull: false,
      field: 'raw_payload_hex',
    },
    expiresAtUnix: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'expires_at_unix',
    },
    status: {
      type: DataTypes.ENUM('PENDING', 'USED', 'EXPIRED', 'REJECTED'),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'payment_challenges',
    timestamps: true,
    updatedAt: false,
    indexes: [
      { name: 'idx_challenges_order', fields: ['order_id'] },
      { name: 'idx_challenges_card', fields: ['card_id'] },
    ],
  }
);
