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
import { User } from './User';

export type OrderStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
export type OrderPaymentMethod = 'SMART_CARD_WALLET' | 'VIETQR_SEPAY' | 'CASH';

export class Order extends Model<
  InferAttributes<Order>,
  InferCreationAttributes<Order>
> {
  declare id: CreationOptional<number>;
  declare orderCode: string;
  declare staffId: ForeignKey<User['id']>;
  declare studentId: ForeignKey<Student['studentId']> | null;
  declare totalAmount: number;
  declare description: CreationOptional<string | null>;
  declare status: CreationOptional<OrderStatus>;
  declare paymentMethod: CreationOptional<OrderPaymentMethod>;
  declare productId: CreationOptional<number | null>;
  declare quantity: CreationOptional<number>;
  declare vietqrRef: CreationOptional<string | null>;
  declare vietqrTransferContent: CreationOptional<string | null>;
  declare vietqrUrl: CreationOptional<string | null>;
  declare sepayTxId: CreationOptional<string | null>;
  declare paidAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Order.init(
  {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    orderCode: {
      type: DataTypes.STRING(32),
      allowNull: false,
      unique: true,
      field: 'order_code',
    },
    staffId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'staff_id',
    },
    studentId: {
      type: DataTypes.STRING(32),
      allowNull: true,
      field: 'student_id',
    },
    totalAmount: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: false,
      field: 'total_amount',
      validate: { min: 1 },
    },
    description: {
      type: DataTypes.STRING(255),
      allowNull: true,
      defaultValue: null,
    },
    status: {
      type: DataTypes.ENUM('PENDING', 'PAID', 'FAILED', 'CANCELLED'),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    paymentMethod: {
      type: DataTypes.ENUM('SMART_CARD_WALLET', 'VIETQR_SEPAY', 'CASH'),
      allowNull: false,
      defaultValue: 'SMART_CARD_WALLET',
      field: 'payment_method',
    },
    productId: {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      field: 'product_id',
    },
    quantity: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 1,
    },
    vietqrRef: {
      type: DataTypes.STRING(64),
      allowNull: true,
      unique: true,
      field: 'vietqr_ref',
    },
    vietqrTransferContent: {
      type: DataTypes.STRING(128),
      allowNull: true,
      field: 'vietqr_transfer_content',
    },
    vietqrUrl: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'vietqr_url',
    },
    sepayTxId: {
      type: DataTypes.STRING(64),
      allowNull: true,
      unique: true,
      field: 'sepay_tx_id',
    },
    paidAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'paid_at',
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'orders',
    timestamps: true,
    indexes: [{ name: 'idx_orders_status', fields: ['status'] }],
  }
);
