'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    if (normalizedTables.includes('classrooms')) {
      const desc = await queryInterface.describeTable('classrooms');
      if (!desc.status) {
        await queryInterface.addColumn('classrooms', 'status', {
          type: Sequelize.ENUM('ACTIVE', 'LOCKED'),
          allowNull: false,
          defaultValue: 'ACTIVE',
        });
      }
    }

    if (normalizedTables.includes('attendance_sessions')) {
      const desc = await queryInterface.describeTable('attendance_sessions');
      if (!desc.status) {
        await queryInterface.addColumn('attendance_sessions', 'status', {
          type: Sequelize.ENUM('ACTIVE', 'LOCKED'),
          allowNull: false,
          defaultValue: 'ACTIVE',
        });
      }
    }
  },

  async down(queryInterface) {
    try {
      await queryInterface.removeColumn('attendance_sessions', 'status');
    } catch {
      // ignore
    }
    try {
      await queryInterface.removeColumn('classrooms', 'status');
    } catch {
      // ignore
    }
  },
};
