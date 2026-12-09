import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { ADMIN_PERMISSIONS } from '../../middlewares/admin/requirePermission.middleware';
import { Role, sequelize } from '../../models';

function parseRoleId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid role id', 400, 'INVALID_REQUEST');
  }
  return id;
}

function serializeRole(role: Role) {
  const permissions = Array.isArray(role.permissions) ? role.permissions : [];
  return {
    id: Number(role.id),
    title: role.title,
    description: role.description,
    permissions,
    countPermissions: Number(role.countPermissions),
    deleted: Boolean(role.deleted),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  };
}

/**
 * GET /api/v1/admin/roles
 */
export async function index(_req: Request, res: Response): Promise<void> {
  const roles = await Role.findAll({
    where: { deleted: false },
    order: [['createdAt', 'DESC']],
  });

  res.status(200).json({
    success: true,
    data: roles.map(serializeRole),
  });
}

/**
 * GET /api/v1/admin/roles/create
 */
export function create(_req: Request, res: Response): void {
  res.status(200).json({
    success: true,
    message: 'Form tạo nhóm quyền',
    data: {
      availablePermissions: ADMIN_PERMISSIONS,
    },
  });
}

/**
 * POST /api/v1/admin/roles/create
 */
export async function createPost(req: Request, res: Response): Promise<void> {
  const { title, description = '', permissions = [] } = req.body as {
    title: string;
    description?: string;
    permissions?: string[];
  };

  const uniquePermissions = Array.from(new Set(permissions));

  const newRole = await Role.create({
    title: title.trim(),
    description: description.trim(),
    permissions: uniquePermissions,
    countPermissions: uniquePermissions.length,
    deleted: false,
  });

  res.status(201).json({
    success: true,
    message: 'Tạo nhóm quyền thành công',
    data: serializeRole(newRole),
  });
}

/**
 * GET /api/v1/admin/roles/edit/:id
 */
export async function edit(req: Request, res: Response): Promise<void> {
  const roleId = parseRoleId(String(req.params.id));
  const role = await Role.findOne({ where: { id: roleId, deleted: false } });
  if (!role) {
    throw new AppError('Không tìm thấy nhóm quyền', 404, 'ROLE_NOT_FOUND');
  }

  res.status(200).json({
    success: true,
    data: serializeRole(role),
  });
}

/**
 * PATCH /api/v1/admin/roles/edit/:id
 */
export async function editPatch(req: Request, res: Response): Promise<void> {
  const roleId = parseRoleId(String(req.params.id));
  const role = await Role.findOne({ where: { id: roleId, deleted: false } });
  if (!role) {
    throw new AppError('Không tìm thấy nhóm quyền', 404, 'ROLE_NOT_FOUND');
  }

  const { title, description } = req.body as {
    title?: string;
    description?: string;
  };

  await role.update({
    ...(title !== undefined ? { title: title.trim() } : {}),
    ...(description !== undefined ? { description: description.trim() } : {}),
  });

  res.status(200).json({
    success: true,
    message: 'Cập nhật thành công',
    data: serializeRole(role),
  });
}

/**
 * DELETE /api/v1/admin/roles/delete/:id
 */
export async function deleteRole(req: Request, res: Response): Promise<void> {
  const roleId = parseRoleId(String(req.params.id));
  const role = await Role.findOne({ where: { id: roleId, deleted: false } });
  if (!role) {
    throw new AppError('Không tìm thấy nhóm quyền', 404, 'ROLE_NOT_FOUND');
  }

  await role.update({ deleted: true });

  res.status(200).json({
    success: true,
    message: 'Xóa thành công',
    data: { id: roleId, deleted: true },
  });
}

/**
 * GET /api/v1/admin/roles/permissions
 */
export async function permission(_req: Request, res: Response): Promise<void> {
  const roles = await Role.findAll({
    where: { deleted: false },
    order: [['id', 'ASC']],
  });

  res.status(200).json({
    success: true,
    data: roles.map(serializeRole),
  });
}

/**
 * PATCH /api/v1/admin/roles/permissions
 */
export async function permissionPatch(req: Request, res: Response): Promise<void> {
  const raw = (req.body as { permissions: string | Array<{ id: number; permissions?: string[] }> })
    .permissions;
  const rolesPayload = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Array<{
    id: number;
    permissions?: string[];
  }>;

  await sequelize.transaction(async (t) => {
    for (const item of rolesPayload) {
      const roleId = Number(item.id);
      const perms = Array.isArray(item.permissions) ? Array.from(new Set(item.permissions)) : [];
      await Role.update(
        {
          permissions: perms,
          countPermissions: perms.length,
        },
        {
          where: { id: roleId, deleted: false },
          transaction: t,
        }
      );
    }
  });

  res.status(200).json({
    success: true,
    message: 'Cập nhật phân quyền thành công',
  });
}
