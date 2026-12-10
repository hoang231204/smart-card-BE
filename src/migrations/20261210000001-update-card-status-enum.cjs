'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('cards', 'card_status', {
      type: Sequelize.ENUM('PENDING', 'INIT', 'ACTIVE', 'SUSPENDED', 'BLOCKED', 'REVOKED'),
      allowNull: false,
      defaultValue: 'PENDING',
    });

    await queryInterface.sequelize.query(
      "UPDATE cards SET card_status = 'PENDING' WHERE card_status = 'INIT'"
    );

    await queryInterface.changeColumn('cards', 'card_status', {
      type: Sequelize.ENUM('PENDING', 'ACTIVE', 'SUSPENDED', 'BLOCKED', 'REVOKED'),
      allowNull: false,
      defaultValue: 'PENDING',
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn('cards', 'card_status', {
      type: Sequelize.ENUM('PENDING', 'INIT', 'ACTIVE', 'SUSPENDED', 'BLOCKED', 'REVOKED'),
      allowNull: false,
      defaultValue: 'INIT',
    });

    await queryInterface.sequelize.query(
      "UPDATE cards SET card_status = 'INIT' WHERE card_status = 'PENDING'"
    );
    await queryInterface.sequelize.query(
      "UPDATE cards SET card_status = 'BLOCKED' WHERE card_status = 'SUSPENDED'"
    );

    await queryInterface.changeColumn('cards', 'card_status', {
      type: Sequelize.ENUM('INIT', 'ACTIVE', 'BLOCKED', 'REVOKED'),
      allowNull: false,
      defaultValue: 'INIT',
    });
  },
};
