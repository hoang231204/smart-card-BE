'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalized = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(Object.values(t)[0]).toLowerCase()
    );

    if (!normalized.includes('pin_reset_requests')) {
      await queryInterface.createTable('pin_reset_requests', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        student_id: {
          type: Sequelize.STRING(32),
          allowNull: false,
        },
        card_id: {
          type: Sequelize.STRING(64),
          allowNull: false,
        },
        card_number: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        reason: {
          type: Sequelize.STRING(255),
          allowNull: false,
          defaultValue: '',
        },
        status: {
          type: Sequelize.ENUM('PENDING', 'APPROVED', 'REJECTED'),
          allowNull: false,
          defaultValue: 'PENDING',
        },
        admin_note: {
          type: Sequelize.STRING(255),
          allowNull: true,
          defaultValue: null,
        },
        processed_by: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
          defaultValue: null,
        },
        processed_at: {
          type: Sequelize.DATE,
          allowNull: true,
          defaultValue: null,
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

      await queryInterface.addIndex('pin_reset_requests', ['status', 'created_at'], {
        name: 'idx_pin_reset_status_created',
      });
      await queryInterface.addIndex('pin_reset_requests', ['card_id', 'status'], {
        name: 'idx_pin_reset_card_status',
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('pin_reset_requests');
  },
};
