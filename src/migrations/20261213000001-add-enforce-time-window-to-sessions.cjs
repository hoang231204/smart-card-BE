'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    if (normalizedTables.includes('attendance_sessions')) {
      const desc = await queryInterface.describeTable('attendance_sessions');
      if (!desc.enforce_time_window) {
        await queryInterface.addColumn('attendance_sessions', 'enforce_time_window', {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        });
      }
    }
  },

  async down(queryInterface) {
    try {
      await queryInterface.removeColumn('attendance_sessions', 'enforce_time_window');
    } catch {
      // ignore
    }
  },
};
