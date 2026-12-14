'use strict';

module.exports = {
  async up(queryInterface) {
    const [indexes] = await queryInterface.sequelize.query(
      'SHOW INDEX FROM `classroom_attendances`'
    );
    const indexNames = new Set(indexes.map((row) => String(row.Key_name)));

    // 1. Add a dedicated non-unique index on classroom_id first so MySQL allows
    //    dropping the old unique index uq_classroom_student_code used by the FK.
    if (!indexNames.has('idx_classroom_attendances_classroom_id')) {
      await queryInterface.addIndex('classroom_attendances', ['classroom_id'], {
        name: 'idx_classroom_attendances_classroom_id',
      });
    }

    // 2. Drop the legacy (classroom_id, student_code) unique constraint that blocks
    //    creating a 2nd attendance session for the same classroom.
    if (indexNames.has('uq_classroom_student_code')) {
      await queryInterface.removeIndex('classroom_attendances', 'uq_classroom_student_code');
    }

    // 3. Ensure (session_id, student_code) unique constraint exists.
    if (!indexNames.has('uq_session_student_code')) {
      await queryInterface.addConstraint('classroom_attendances', {
        fields: ['session_id', 'student_code'],
        type: 'unique',
        name: 'uq_session_student_code',
      });
    }
  },

  async down(queryInterface) {
    const [indexes] = await queryInterface.sequelize.query(
      'SHOW INDEX FROM `classroom_attendances`'
    );
    const indexNames = new Set(indexes.map((row) => String(row.Key_name)));

    if (!indexNames.has('uq_classroom_student_code')) {
      await queryInterface.addConstraint('classroom_attendances', {
        fields: ['classroom_id', 'student_code'],
        type: 'unique',
        name: 'uq_classroom_student_code',
      });
    }

    if (indexNames.has('idx_classroom_attendances_classroom_id')) {
      await queryInterface.removeIndex(
        'classroom_attendances',
        'idx_classroom_attendances_classroom_id'
      );
    }
  },
};
