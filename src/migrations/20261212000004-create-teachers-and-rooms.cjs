'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    if (!normalizedTables.includes('teachers')) {
      await queryInterface.createTable('teachers', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        user_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          unique: true,
          references: {
            model: 'users',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        teacher_code: {
          type: Sequelize.STRING(32),
          allowNull: false,
          unique: true,
        },
        full_name: {
          type: Sequelize.STRING(150),
          allowNull: false,
        },
        email: {
          type: Sequelize.STRING(150),
          allowNull: true,
        },
        phone: {
          type: Sequelize.STRING(32),
          allowNull: true,
        },
        department: {
          type: Sequelize.STRING(128),
          allowNull: true,
        },
        status: {
          type: Sequelize.ENUM('ACTIVE', 'LOCKED'),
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
    }

    if (!normalizedTables.includes('rooms')) {
      await queryInterface.createTable('rooms', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        code: {
          type: Sequelize.STRING(64),
          allowNull: false,
          unique: true,
        },
        name: {
          type: Sequelize.STRING(150),
          allowNull: false,
        },
        building: {
          type: Sequelize.STRING(128),
          allowNull: true,
        },
        capacity: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 60,
        },
        status: {
          type: Sequelize.ENUM('ACTIVE', 'LOCKED'),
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
    }

    if (normalizedTables.includes('classrooms')) {
      const desc = await queryInterface.describeTable('classrooms');
      if (!desc.room_id) {
        await queryInterface.addColumn('classrooms', 'room_id', {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
          references: {
            model: 'rooms',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        });
      }
    }
  },

  async down(queryInterface) {
    try {
      await queryInterface.removeColumn('classrooms', 'room_id');
    } catch {
      // ignore
    }
    try {
      await queryInterface.dropTable('rooms');
    } catch {
      // ignore
    }
    try {
      await queryInterface.dropTable('teachers');
    } catch {
      // ignore
    }
  },
};
