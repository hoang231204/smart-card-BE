'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. Expand enum to include OPERATOR, migrate existing CANTEEN_STAFF rows, then remove CANTEEN_STAFF
    await queryInterface.changeColumn('users', 'role', {
      type: Sequelize.ENUM('STUDENT', 'ADMIN', 'CANTEEN_STAFF', 'OPERATOR'),
      allowNull: false,
    });
    await queryInterface.sequelize.query(
      "UPDATE users SET role = 'OPERATOR' WHERE role = 'CANTEEN_STAFF'"
    );
    await queryInterface.changeColumn('users', 'role', {
      type: Sequelize.ENUM('STUDENT', 'ADMIN', 'OPERATOR'),
      allowNull: false,
    });

    // 2. Add description column to orders for general payment requests
    const ordersTable = await queryInterface.describeTable('orders');
    if (!ordersTable.description) {
      await queryInterface.addColumn('orders', 'description', {
        type: Sequelize.STRING(255),
        allowNull: true,
        defaultValue: null,
      });
    }

    // 3. Drop order_items and menu_items tables if present
    await queryInterface.dropTable('order_items').catch(() => undefined);
    await queryInterface.dropTable('menu_items').catch(() => undefined);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn('users', 'role', {
      type: Sequelize.ENUM('STUDENT', 'ADMIN', 'CANTEEN_STAFF', 'OPERATOR'),
      allowNull: false,
    });
    await queryInterface.sequelize.query(
      "UPDATE users SET role = 'CANTEEN_STAFF' WHERE role = 'OPERATOR'"
    );
    await queryInterface.changeColumn('users', 'role', {
      type: Sequelize.ENUM('STUDENT', 'ADMIN', 'CANTEEN_STAFF'),
      allowNull: false,
    });

    const ordersTable = await queryInterface.describeTable('orders');
    if (ordersTable.description) {
      await queryInterface.removeColumn('orders', 'description');
    }
  },
};
