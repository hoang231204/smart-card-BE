'use strict';

async function safeAddIndex(queryInterface, table, fields, name) {
  try {
    const existing = await queryInterface.showIndex(table);
    if (Array.isArray(existing) && existing.some((idx) => idx.name === name)) {
      return;
    }
    await queryInterface.addIndex(table, fields, { name });
  } catch {
    // Ignore if table does not exist or index already exists
  }
}

async function safeRemoveIndex(queryInterface, table, name) {
  try {
    await queryInterface.removeIndex(table, name);
  } catch {
    // Ignore if missing
  }
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await safeAddIndex(queryInterface, 'orders', ['created_at'], 'idx_orders_created_at');
    await safeAddIndex(queryInterface, 'orders', ['status', 'created_at'], 'idx_orders_status_created');
    await safeAddIndex(queryInterface, 'transactions', ['created_at'], 'idx_transactions_created_at');
    await safeAddIndex(queryInterface, 'transactions', ['student_id', 'created_at'], 'idx_transactions_student_created');
    await safeAddIndex(queryInterface, 'audit_logs', ['created_at'], 'idx_audit_logs_created_at');
    await safeAddIndex(queryInterface, 'apdu_logs', ['card_id', 'created_at'], 'idx_apdu_logs_card_created');
  },

  async down(queryInterface) {
    await safeRemoveIndex(queryInterface, 'orders', 'idx_orders_created_at');
    await safeRemoveIndex(queryInterface, 'orders', 'idx_orders_status_created');
    await safeRemoveIndex(queryInterface, 'transactions', 'idx_transactions_created_at');
    await safeRemoveIndex(queryInterface, 'transactions', 'idx_transactions_student_created');
    await safeRemoveIndex(queryInterface, 'audit_logs', 'idx_audit_logs_created_at');
    await safeRemoveIndex(queryInterface, 'apdu_logs', 'idx_apdu_logs_card_created');
  },
};
