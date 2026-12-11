'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. Add TEACHER to users.role ENUM
    await queryInterface.changeColumn('users', 'role', {
      type: Sequelize.ENUM('STUDENT', 'ADMIN', 'OPERATOR', 'TEACHER'),
      allowNull: false,
    });

    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    // 2. Create classrooms table
    if (!normalizedTables.includes('classrooms')) {
      await queryInterface.createTable('classrooms', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        name: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        room: {
          type: Sequelize.STRING(128),
          allowNull: false,
        },
        class_date: {
          type: Sequelize.DATEONLY,
          allowNull: false,
        },
        start_time: {
          type: Sequelize.STRING(8),
          allowNull: false,
        },
        end_time: {
          type: Sequelize.STRING(8),
          allowNull: false,
        },
        late_grace_minutes: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 10,
        },
        teacher_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          references: {
            model: 'users',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      });

      await queryInterface.addIndex('classrooms', ['teacher_id', 'class_date'], {
        name: 'idx_classrooms_teacher_date',
      });
    }

    // 3. Create classroom_attendances table
    if (!normalizedTables.includes('classroom_attendances')) {
      await queryInterface.createTable('classroom_attendances', {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        classroom_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          references: {
            model: 'classrooms',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        student_code: {
          type: Sequelize.STRING(32),
          allowNull: false,
        },
        full_name: {
          type: Sequelize.STRING(150),
          allowNull: false,
        },
        class_name: {
          type: Sequelize.STRING(64),
          allowNull: true,
        },
        card_number: {
          type: Sequelize.STRING(64),
          allowNull: true,
        },
        card_id: {
          type: Sequelize.CHAR(36),
          allowNull: true,
        },
        check_in_time: {
          type: Sequelize.STRING(16),
          allowNull: true,
        },
        check_in_status: {
          type: Sequelize.ENUM('ON_TIME', 'LATE', 'ABSENT'),
          allowNull: false,
          defaultValue: 'ABSENT',
        },
        late_minutes: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
        },
        check_in_counter: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
        },
        check_in_signature_hex: {
          type: Sequelize.CHAR(128),
          allowNull: true,
        },
        check_out_time: {
          type: Sequelize.STRING(16),
          allowNull: true,
        },
        check_out_status: {
          type: Sequelize.ENUM('CHECKED_OUT', 'LEFT_EARLY', 'NOT_CHECKED_OUT'),
          allowNull: false,
          defaultValue: 'NOT_CHECKED_OUT',
        },
        check_out_counter: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
        },
        check_out_signature_hex: {
          type: Sequelize.CHAR(128),
          allowNull: true,
        },
        completed: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      });

      await queryInterface.addConstraint('classroom_attendances', {
        fields: ['classroom_id', 'student_code'],
        type: 'unique',
        name: 'uq_classroom_student_code',
      });

      await queryInterface.addIndex('classroom_attendances', ['student_code'], {
        name: 'idx_classroom_attendances_student',
      });
    }
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('classroom_attendances');
    await queryInterface.dropTable('classrooms');
    await queryInterface.changeColumn('users', 'role', {
      type: Sequelize.ENUM('STUDENT', 'ADMIN', 'OPERATOR'),
      allowNull: false,
    });
  },
};
