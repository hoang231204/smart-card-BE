'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    if (normalizedTables.includes('students')) {
      const desc = await queryInterface.describeTable('students');
      if (!desc.mk_admin_wrapped) {
        await queryInterface.addColumn('students', 'mk_admin_wrapped', {
          type: Sequelize.TEXT,
          allowNull: true,
        });
      }
      if (!desc.mk_pin_wrapped) {
        await queryInterface.addColumn('students', 'mk_pin_wrapped', {
          type: Sequelize.TEXT,
          allowNull: true,
        });
      }
      if (!desc.mk_pin_salt) {
        await queryInterface.addColumn('students', 'mk_pin_salt', {
          type: Sequelize.CHAR(32),
          allowNull: true,
        });
      }
      if (!desc.mk_kdf_iterations) {
        await queryInterface.addColumn('students', 'mk_kdf_iterations', {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 100000,
        });
      }
    }
  },

  async down(queryInterface) {
    for (const col of ['mk_kdf_iterations', 'mk_pin_salt', 'mk_pin_wrapped', 'mk_admin_wrapped']) {
      try {
        await queryInterface.removeColumn('students', col);
      } catch {
        // ignore
      }
    }
  },
};
