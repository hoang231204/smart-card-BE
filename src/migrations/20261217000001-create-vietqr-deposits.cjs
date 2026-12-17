'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('vietqr_deposits', {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      txn_ref: {
        type: Sequelize.STRING(64),
        allowNull: false,
        unique: true,
      },
      student_id: {
        type: Sequelize.STRING(32),
        allowNull: false,
        references: { model: 'students', key: 'student_id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      actor_user_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      card_id: {
        type: Sequelize.CHAR(36),
        allowNull: true,
        references: { model: 'cards', key: 'card_id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      amount: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
      },
      transfer_content: {
        type: Sequelize.STRING(128),
        allowNull: false,
      },
      bank_id: {
        type: Sequelize.STRING(32),
        allowNull: false,
      },
      account_no: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      account_name: {
        type: Sequelize.STRING(128),
        allowNull: false,
      },
      qr_url: {
        type: Sequelize.TEXT,
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      sepay_tx_id: {
        type: Sequelize.STRING(64),
        allowNull: true,
        unique: true,
      },
      bank_reference_code: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      bank_gateway: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      paid_amount: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
      },
      paid_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      transaction_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'transactions', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      raw_webhook_payload: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      expires_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
      },
    });

    await queryInterface.addIndex('vietqr_deposits', ['student_id', 'created_at'], {
      name: 'idx_vietqr_student_created',
    });
    await queryInterface.addIndex('vietqr_deposits', ['status', 'expires_at'], {
      name: 'idx_vietqr_status_expires',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('vietqr_deposits');
  },
};
