'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('students');
    if (!table.photo_base64) {
      await queryInterface.addColumn('students', 'photo_base64', {
        type: Sequelize.TEXT('medium'),
        allowNull: true,
        after: 'profile_auth_tag',
      });
    }
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('students');
    if (table.photo_base64) {
      await queryInterface.removeColumn('students', 'photo_base64');
    }
  },
};
