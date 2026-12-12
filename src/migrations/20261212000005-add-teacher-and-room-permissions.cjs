'use strict';

const NEW_PERMISSIONS = [
  'teacher_view',
  'teacher_create',
  'teacher_edit',
  'teacher_delete',
  'room_view',
  'room_create',
  'room_edit',
  'room_delete',
];

module.exports = {
  async up(queryInterface) {
    const [roles] = await queryInterface.sequelize.query(
      "SELECT id, title, permissions FROM roles WHERE deleted = 0 AND LOWER(title) IN ('admin', 'quản trị viên', 'administrator')"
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

      const merged = Array.from(new Set([...current, ...NEW_PERMISSIONS]));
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
  },

  async down(queryInterface) {
    const [roles] = await queryInterface.sequelize.query(
      'SELECT id, permissions FROM roles WHERE deleted = 0'
    );

    const removeSet = new Set(NEW_PERMISSIONS);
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

      const filtered = current.filter((p) => !removeSet.has(p));
      if (filtered.length !== current.length) {
        await queryInterface.sequelize.query(
          'UPDATE roles SET permissions = :permissions, count_permissions = :count WHERE id = :id',
          {
            replacements: {
              id: role.id,
              permissions: JSON.stringify(filtered),
              count: filtered.length,
            },
          }
        );
      }
    }
  },
};
