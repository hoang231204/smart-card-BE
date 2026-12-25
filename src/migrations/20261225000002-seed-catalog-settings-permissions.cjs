'use strict';

const ALL_NEW_PERMISSIONS = [
  'product_category_view',
  'product_category_create',
  'product_category_edit',
  'product_category_delete',
  'product_view',
  'product_create',
  'product_edit',
  'product_delete',
  'setting_view',
  'setting_edit',
];

const OPERATOR_NEW_PERMISSIONS = [
  'product_category_view',
  'product_category_create',
  'product_category_edit',
  'product_category_delete',
  'product_view',
  'product_create',
  'product_edit',
  'product_delete',
];

async function mergeRolePermissions(queryInterface, role, toAdd) {
  let current = [];
  try {
    current = Array.isArray(role.permissions)
      ? role.permissions
      : typeof role.permissions === 'string'
        ? JSON.parse(role.permissions)
        : [];
  } catch {
    current = [];
  }
  const merged = Array.from(new Set([...current, ...toAdd]));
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

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const [roles] = await queryInterface.sequelize.query(
      'SELECT id, title, permissions FROM roles WHERE deleted = 0'
    );

    if (!Array.isArray(roles)) return;

    for (const role of roles) {
      const title = String(role.title || '').trim().toLowerCase();
      if (title === 'admin' || title === 'administrator' || title === 'quản trị viên') {
        await mergeRolePermissions(queryInterface, role, ALL_NEW_PERMISSIONS);
      } else if (title === 'operator' || title === 'vận hành' || title === 'nhân viên') {
        await mergeRolePermissions(queryInterface, role, OPERATOR_NEW_PERMISSIONS);
      }
    }
  },

  async down(queryInterface) {
    const [roles] = await queryInterface.sequelize.query(
      'SELECT id, permissions FROM roles WHERE deleted = 0'
    );
    if (!Array.isArray(roles)) return;

    const removeSet = new Set(ALL_NEW_PERMISSIONS);
    for (const role of roles) {
      let current = [];
      try {
        current = Array.isArray(role.permissions)
          ? role.permissions
          : typeof role.permissions === 'string'
            ? JSON.parse(role.permissions)
            : [];
      } catch {
        current = [];
      }
      const next = current.filter((p) => !removeSet.has(p));
      await queryInterface.sequelize.query(
        'UPDATE roles SET permissions = :permissions, count_permissions = :count WHERE id = :id',
        {
          replacements: {
            id: role.id,
            permissions: JSON.stringify(next),
            count: next.length,
          },
        }
      );
    }
  },
};
