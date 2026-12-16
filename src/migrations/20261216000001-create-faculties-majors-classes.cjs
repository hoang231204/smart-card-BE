'use strict';

const FACULTY_PERMISSIONS = [
  'faculty_view',
  'faculty_create',
  'faculty_edit',
  'faculty_delete',
];

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    if (!normalizedTables.includes('faculties')) {
      await queryInterface.createTable('faculties', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        code: {
          type: Sequelize.STRING(32),
          allowNull: false,
          unique: true,
        },
        name: {
          type: Sequelize.STRING(150),
          allowNull: false,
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

    if (!normalizedTables.includes('majors')) {
      await queryInterface.createTable('majors', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        faculty_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          references: {
            model: 'faculties',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        name: {
          type: Sequelize.STRING(150),
          allowNull: false,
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

    if (!normalizedTables.includes('student_classes')) {
      await queryInterface.createTable('student_classes', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        major_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          references: {
            model: 'majors',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        name: {
          type: Sequelize.STRING(100),
          allowNull: false,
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

    if (normalizedTables.includes('roles')) {
      const [roles] = await queryInterface.sequelize.query(
        "SELECT id, permissions FROM roles WHERE deleted = 0 AND LOWER(title) IN ('admin', 'quản trị viên', 'administrator')"
      );
      for (const role of roles) {
        let current = [];
        try {
          current = typeof role.permissions === 'string'
            ? JSON.parse(role.permissions)
            : Array.isArray(role.permissions)
              ? role.permissions
              : [];
        } catch {
          current = [];
        }
        const merged = Array.from(new Set([...current, ...FACULTY_PERMISSIONS]));
        await queryInterface.sequelize.query(
          'UPDATE roles SET permissions = :permissions, count_permissions = :count WHERE id = :id',
          {
            replacements: {
              id: role.id,
              permissions: JSON.stringify(merged),
              count: merged.length,
            },
          }
        );
      }
    }
  },

  async down(queryInterface) {
    for (const table of ['student_classes', 'majors', 'faculties']) {
      try {
        await queryInterface.dropTable(table);
      } catch {
        // ignore
      }
    }
  },
};
