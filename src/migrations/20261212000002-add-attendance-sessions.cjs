'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) =>
      typeof t === 'string' ? t.toLowerCase() : String(t.tableName || '').toLowerCase()
    );

    // 1. Relax old schedule columns on classrooms (schedule now lives on attendance_sessions)
    if (normalizedTables.includes('classrooms')) {
      const desc = await queryInterface.describeTable('classrooms');
      if (desc.room) {
        await queryInterface.changeColumn('classrooms', 'room', {
          type: Sequelize.STRING(128),
          allowNull: true,
        });
      }
      if (desc.class_date) {
        await queryInterface.changeColumn('classrooms', 'class_date', {
          type: Sequelize.DATEONLY,
          allowNull: true,
        });
      }
      if (desc.start_time) {
        await queryInterface.changeColumn('classrooms', 'start_time', {
          type: Sequelize.STRING(8),
          allowNull: true,
        });
      }
      if (desc.end_time) {
        await queryInterface.changeColumn('classrooms', 'end_time', {
          type: Sequelize.STRING(8),
          allowNull: true,
        });
      }
    }

    // 2. Create classroom_students table (roster imported from Excel)
    if (!normalizedTables.includes('classroom_students')) {
      await queryInterface.createTable('classroom_students', {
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

      await queryInterface.addConstraint('classroom_students', {
        fields: ['classroom_id', 'student_code'],
        type: 'unique',
        name: 'uq_classroom_students_code',
      });
    }

    // 3. Create attendance_sessions table (each attendance session inside a classroom)
    if (!normalizedTables.includes('attendance_sessions')) {
      await queryInterface.createTable('attendance_sessions', {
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
        title: {
          type: Sequelize.STRING(150),
          allowNull: false,
        },
        room: {
          type: Sequelize.STRING(128),
          allowNull: false,
        },
        session_date: {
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
        created_by: {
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

      await queryInterface.addIndex('attendance_sessions', ['classroom_id', 'session_date'], {
        name: 'idx_attendance_sessions_class_date',
      });
    }

    // 4. Add session_id column to classroom_attendances and replace unique constraint
    if (normalizedTables.includes('classroom_attendances')) {
      const attDesc = await queryInterface.describeTable('classroom_attendances');
      if (!attDesc.session_id) {
        await queryInterface.addColumn('classroom_attendances', 'session_id', {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: true,
          references: {
            model: 'attendance_sessions',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        });

        try {
          await queryInterface.removeConstraint('classroom_attendances', 'uq_classroom_student_code');
        } catch {
          // Ignore if already removed
        }

        await queryInterface.addConstraint('classroom_attendances', {
          fields: ['session_id', 'student_code'],
          type: 'unique',
          name: 'uq_session_student_code',
        });
      }
    }
  },

  async down(queryInterface) {
    try {
      await queryInterface.removeConstraint('classroom_attendances', 'uq_session_student_code');
    } catch {
      // ignore
    }
    try {
      await queryInterface.removeColumn('classroom_attendances', 'session_id');
    } catch {
      // ignore
    }
    await queryInterface.dropTable('attendance_sessions');
    await queryInterface.dropTable('classroom_students');
  },
};
