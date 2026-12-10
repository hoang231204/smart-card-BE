'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const cardsDesc = await queryInterface.describeTable('cards');
    if (!cardsDesc.must_change_pin) {
      await queryInterface.addColumn('cards', 'must_change_pin', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        after: 'pin_attempts_remaining',
      });
    }

    if (!cardsDesc.profile_sync_status) {
      await queryInterface.addColumn('cards', 'profile_sync_status', {
        type: Sequelize.ENUM('SYNCED', 'OUT_OF_SYNC'),
        allowNull: false,
        defaultValue: 'SYNCED',
        after: 'must_change_pin',
      });
    }

    const txDesc = await queryInterface.describeTable('transactions');
    if (!txDesc.idempotency_key) {
      await queryInterface.addColumn('transactions', 'idempotency_key', {
        type: Sequelize.STRING(128),
        allowNull: true,
        unique: true,
        after: 'tx_code',
      });
    }

    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );
    if (!normalizedTables.includes('ledger_entries')) {
      await queryInterface.createTable('ledger_entries', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        transaction_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          references: { model: 'transactions', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        account_type: {
          type: Sequelize.ENUM('SYSTEM_CASH', 'STUDENT_WALLET', 'MERCHANT_REVENUE'),
          allowNull: false,
        },
        student_id: {
          type: Sequelize.STRING(32),
          allowNull: true,
        },
        entry_type: {
          type: Sequelize.ENUM('DEBIT', 'CREDIT'),
          allowNull: false,
        },
        amount: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
        },
        balance_after: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      });
      await queryInterface.addIndex('ledger_entries', ['transaction_id'], {
        name: 'idx_ledger_tx',
      });
      await queryInterface.addIndex('ledger_entries', ['student_id', 'created_at'], {
        name: 'idx_ledger_student_created',
      });
    }
  },

  async down(queryInterface) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );
    if (normalizedTables.includes('ledger_entries')) {
      await queryInterface.dropTable('ledger_entries');
    }

    const txDesc = await queryInterface.describeTable('transactions');
    if (txDesc.idempotency_key) {
      await queryInterface.removeColumn('transactions', 'idempotency_key');
    }

    const cardsDesc = await queryInterface.describeTable('cards');
    if (cardsDesc.profile_sync_status) {
      await queryInterface.removeColumn('cards', 'profile_sync_status');
    }
    if (cardsDesc.must_change_pin) {
      await queryInterface.removeColumn('cards', 'must_change_pin');
    }
  },
};
