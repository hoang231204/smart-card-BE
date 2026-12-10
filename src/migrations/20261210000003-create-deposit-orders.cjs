'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );
    if (normalizedTables.includes('deposit_orders')) {
      return;
    }

    await queryInterface.createTable('deposit_orders', {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      vnp_txn_ref: {
        type: Sequelize.STRING(64),
        allowNull: false,
        unique: true,
      },
      student_id: {
        type: Sequelize.STRING(32),
        allowNull: false,
      },
      actor_user_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
      },
      card_id: {
        type: Sequelize.CHAR(36),
        allowNull: true,
      },
      amount: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      order_info: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      ip_addr: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      vnp_create_date: {
        type: Sequelize.STRING(14),
        allowNull: false,
      },
      vnp_expire_date: {
        type: Sequelize.STRING(14),
        allowNull: false,
      },
      expires_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      vnp_transaction_no: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      vnp_bank_code: {
        type: Sequelize.STRING(32),
        allowNull: true,
      },
      vnp_pay_date: {
        type: Sequelize.STRING(14),
        allowNull: true,
      },
      vnp_response_code: {
        type: Sequelize.STRING(16),
        allowNull: true,
      },
      vnp_transaction_status: {
        type: Sequelize.STRING(16),
        allowNull: true,
      },
      transaction_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'transactions', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      raw_ipn_payload: {
        type: Sequelize.JSON,
        allowNull: true,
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

    await queryInterface.addIndex('deposit_orders', ['student_id', 'created_at'], {
      name: 'idx_deposit_student_created',
    });
    await queryInterface.addIndex('deposit_orders', ['status', 'expires_at'], {
      name: 'idx_deposit_status_expires',
    });
  },

  async down(queryInterface) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );
    if (normalizedTables.includes('deposit_orders')) {
      await queryInterface.dropTable('deposit_orders');
    }
  },
};
