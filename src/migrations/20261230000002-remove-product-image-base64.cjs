'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const desc = await queryInterface.describeTable('products');
    if (desc.image_base64) {
      await queryInterface.removeColumn('products', 'image_base64');
    }
  },

  async down(queryInterface, Sequelize) {
    const desc = await queryInterface.describeTable('products');
    if (!desc.image_base64) {
      await queryInterface.addColumn('products', 'image_base64', {
        type: Sequelize.TEXT('long'),
        allowNull: true,
        defaultValue: null,
      });
    }
  },
};
