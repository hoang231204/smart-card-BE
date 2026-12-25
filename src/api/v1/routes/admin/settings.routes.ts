import { Router } from 'express';
import {
  handleGetPaymentMethodSettings,
  handleUpdatePaymentMethodSettings,
} from '../../controllers/admin/settings.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import {
  requireAnyPermission,
  requirePermission,
} from '../../middlewares/admin/requirePermission.middleware';

const router = Router();
router.use(authenticateJWT);

router.get(
  '/payment-methods',
  requireAnyPermission('setting_view', 'order_view', 'order_create'),
  handleGetPaymentMethodSettings
);
router.put(
  '/payment-methods',
  requirePermission('setting_edit'),
  handleUpdatePaymentMethodSettings
);

export default router;
