'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    if (normalizedTables.includes('classrooms')) {
      const desc = await queryInterface.describeTable('classrooms');
      if (!desc.check_in_early_minutes) {
        await queryInterface.addColumn('classrooms', 'check_in_early_minutes', {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 15,
        });
      }
      if (!desc.check_out_early_minutes) {
        await queryInterface.addColumn('classrooms', 'check_out_early_minutes', {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 45,
        });
      }
      if (!desc.check_out_late_minutes) {
        await queryInterface.addColumn('classrooms', 'check_out_late_minutes', {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 15,
        });
      }
    }

    if (normalizedTables.includes('attendance_sessions')) {
      const desc = await queryInterface.describeTable('attendance_sessions');
      if (!desc.check_in_early_minutes) {
        await queryInterface.addColumn('attendance_sessions', 'check_in_early_minutes', {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 15,
        });
      }
      if (!desc.check_out_early_minutes) {
        await queryInterface.addColumn('attendance_sessions', 'check_out_early_minutes', {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 45,
        });
      }
      if (!desc.check_out_late_minutes) {
        await queryInterface.addColumn('attendance_sessions', 'check_out_late_minutes', {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 15,
        });
      }
    }

    if (normalizedTables.includes('classroom_attendances')) {
      await queryInterface.changeColumn('classroom_attendances', 'check_in_status', {
        type: Sequelize.ENUM('ON_TIME', 'LATE', 'ABSENT', 'EXCUSED'),
        allowNull: false,
        defaultValue: 'ABSENT',
      });
      await queryInterface.changeColumn('classroom_attendances', 'check_out_status', {
        type: Sequelize.ENUM('CHECKED_OUT', 'LEFT_EARLY', 'NOT_CHECKED_OUT', 'EXCUSED'),
        allowNull: false,
        defaultValue: 'NOT_CHECKED_OUT',
      });
    }
  },

  async down(queryInterface) {
    const safeDrop = async (table, col) => {
      try {
        await queryInterface.removeColumn(table, col);
      } catch {
        // ignore
      }
    };
    await safeDrop('classrooms', 'check_in_early_minutes');
    await safeDrop('classrooms', 'check_out_early_minutes');
    await safeDrop('classrooms', 'check_out_late_minutes');
    await safeDrop('attendance_sessions', 'check_in_early_minutes');
    await safeDrop('attendance_sessions', 'check_out_early_minutes');
    await safeDrop('attendance_sessions', 'check_out_late_minutes');
  },
};
