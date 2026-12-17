'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tableDesc = await queryInterface.describeTable('classrooms');

    if (!tableDesc.total_sessions) {
      await queryInterface.addColumn('classrooms', 'total_sessions', {
        type: Sequelize.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 10,
      });
    }

    if (!tableDesc.max_excused_absences) {
      await queryInterface.addColumn('classrooms', 'max_excused_absences', {
        type: Sequelize.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 2,
      });
    }
  },

  async down(queryInterface) {
    const tableDesc = await queryInterface.describeTable('classrooms');
    if (tableDesc.max_excused_absences) {
      await queryInterface.removeColumn('classrooms', 'max_excused_absences');
    }
    if (tableDesc.total_sessions) {
      await queryInterface.removeColumn('classrooms', 'total_sessions');
    }
  },
};
