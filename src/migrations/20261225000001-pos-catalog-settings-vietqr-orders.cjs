'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    // 1. system_settings
    if (!normalizedTables.includes('system_settings')) {
      await queryInterface.createTable('system_settings', {
        setting_key: {
          type: Sequelize.STRING(64),
          primaryKey: true,
          allowNull: false,
        },
        setting_value: {
          type: Sequelize.JSON,
          allowNull: false,
        },
        updated_by: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
        },
      });

      await queryInterface.bulkInsert('system_settings', [
        {
          setting_key: 'payment_methods',
          setting_value: JSON.stringify({
            smartCardWallet: true,
            vietqrSepay: true,
          }),
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
    }

    // 2. product_categories (parent-child hierarchy)
    if (!normalizedTables.includes('product_categories')) {
      await queryInterface.createTable('product_categories', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        name: {
          type: Sequelize.STRING(150),
          allowNull: false,
        },
        parent_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
          references: { model: 'product_categories', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        status: {
          type: Sequelize.ENUM('ACTIVE', 'INACTIVE'),
          allowNull: false,
          defaultValue: 'ACTIVE',
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
        },
      });
      await queryInterface.addIndex('product_categories', ['parent_id'], {
        name: 'idx_product_categories_parent',
      });
    }

    // 3. products
    if (!normalizedTables.includes('products')) {
      await queryInterface.createTable('products', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        category_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          references: { model: 'product_categories', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        name: {
          type: Sequelize.STRING(200),
          allowNull: false,
        },
        price: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
        },
        status: {
          type: Sequelize.ENUM('ACTIVE', 'INACTIVE'),
          allowNull: false,
          defaultValue: 'ACTIVE',
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
        },
      });
      await queryInterface.addIndex('products', ['category_id'], {
        name: 'idx_products_category',
      });
    }

    // 4. Extend orders table for direct VietQR + SePay payment & product link
    const ordersDesc = await queryInterface.describeTable('orders');
    if (!ordersDesc.payment_method) {
      await queryInterface.addColumn('orders', 'payment_method', {
        type: Sequelize.ENUM('SMART_CARD_WALLET', 'VIETQR_SEPAY'),
        allowNull: false,
        defaultValue: 'SMART_CARD_WALLET',
      });
    }
    if (!ordersDesc.product_id) {
      await queryInterface.addColumn('orders', 'product_id', {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
      });
    }
    if (!ordersDesc.quantity) {
      await queryInterface.addColumn('orders', 'quantity', {
        type: Sequelize.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      });
    }
    if (!ordersDesc.vietqr_ref) {
      await queryInterface.addColumn('orders', 'vietqr_ref', {
        type: Sequelize.STRING(64),
        allowNull: true,
        unique: true,
      });
    }
    if (!ordersDesc.vietqr_transfer_content) {
      await queryInterface.addColumn('orders', 'vietqr_transfer_content', {
        type: Sequelize.STRING(128),
        allowNull: true,
      });
    }
    if (!ordersDesc.vietqr_url) {
      await queryInterface.addColumn('orders', 'vietqr_url', {
        type: Sequelize.TEXT,
        allowNull: true,
      });
    }
    if (!ordersDesc.sepay_tx_id) {
      await queryInterface.addColumn('orders', 'sepay_tx_id', {
        type: Sequelize.STRING(64),
        allowNull: true,
        unique: true,
      });
    }
    if (!ordersDesc.paid_at) {
      await queryInterface.addColumn('orders', 'paid_at', {
        type: Sequelize.DATE,
        allowNull: true,
      });
    }
  },

  async down(queryInterface) {
    const ordersDesc = await queryInterface.describeTable('orders');
    for (const col of [
      'paid_at',
      'sepay_tx_id',
      'vietqr_url',
      'vietqr_transfer_content',
      'vietqr_ref',
      'quantity',
      'product_id',
      'payment_method',
    ]) {
      if (ordersDesc[col]) {
        await queryInterface.removeColumn('orders', col);
      }
    }
    await queryInterface.dropTable('products').catch(() => undefined);
    await queryInterface.dropTable('product_categories').catch(() => undefined);
    await queryInterface.dropTable('system_settings').catch(() => undefined);
  },
};
