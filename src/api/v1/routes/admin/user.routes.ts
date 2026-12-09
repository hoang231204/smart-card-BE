import { Router } from 'express';
import {
  createAdminUser,
  deleteAdminUser,
  listAdminUsers,
  updateAdminUser,
  updateAdminUserStatus,
} from '../../controllers/admin/user.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';
import {
  validateCreateAdminUser,
  validateUpdateAdminUser,
  validateUpdateAdminUserStatus,
} from '../../validations/admin/user.validation';

const router = Router();

router.use(authenticateJWT);

router.get('/', requirePermission('user_view'), listAdminUsers);
router.post('/', requirePermission('user_create'), validateCreateAdminUser, createAdminUser);
router.put('/:id', requirePermission('user_edit'), validateUpdateAdminUser, updateAdminUser);
router.patch(
  '/:id/status',
  requirePermission('user_edit'),
  validateUpdateAdminUserStatus,
  updateAdminUserStatus
);
router.delete('/:id', requirePermission('user_delete'), deleteAdminUser);

export default router;
