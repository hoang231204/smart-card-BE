'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('orders', 'payment_method', {
      type: Sequelize.ENUM('SMART_CARD_WALLET', 'VIETQR_SEPAY', 'CASH'),
      allowNull: false,
      defaultValue: 'SMART_CARD_WALLET',
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.sequelize.query(
      "UPDATE orders SET payment_method = 'SMART_CARD_WALLET' WHERE payment_method = 'CASH'"
    );
    await queryInterface.changeColumn('orders', 'payment_method', {
      type: Sequelize.ENUM('SMART_CARD_WALLET', 'VIETQR_SEPAY'),
      allowNull: false,
      defaultValue: 'SMART_CARD_WALLET',
    });
  },
};
