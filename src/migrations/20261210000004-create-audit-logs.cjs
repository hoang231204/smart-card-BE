'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );
    if (normalizedTables.includes('audit_logs')) {
      return;
    }

    await queryInterface.createTable('audit_logs', {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      actor_user_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
      },
      actor_username: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      actor_role: {
        type: Sequelize.STRING(32),
        allowNull: true,
      },
      action: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      severity: {
        type: Sequelize.ENUM('INFO', 'MEDIUM', 'HIGH', 'CRITICAL'),
        allowNull: false,
        defaultValue: 'INFO',
      },
      student_id: {
        type: Sequelize.STRING(32),
        allowNull: true,
      },
      card_id: {
        type: Sequelize.CHAR(36),
        allowNull: true,
      },
      result: {
        type: Sequelize.ENUM('SUCCESS', 'FAILED'),
        allowNull: false,
        defaultValue: 'SUCCESS',
      },
      correlation_id: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      ip_addr: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      description: {
        type: Sequelize.STRING(500),
        allowNull: false,
      },
      metadata: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
    });

    await queryInterface.addIndex('audit_logs', ['action', 'created_at'], {
      name: 'idx_audit_action_created',
    });
    await queryInterface.addIndex('audit_logs', ['student_id', 'created_at'], {
      name: 'idx_audit_student_created',
    });
    await queryInterface.addIndex('audit_logs', ['card_id', 'created_at'], {
      name: 'idx_audit_card_created',
    });
    await queryInterface.addIndex('audit_logs', ['severity', 'created_at'], {
      name: 'idx_audit_severity_created',
    });
  },

  async down(queryInterface) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );
    if (normalizedTables.includes('audit_logs')) {
      await queryInterface.dropTable('audit_logs');
    }
  },
};
