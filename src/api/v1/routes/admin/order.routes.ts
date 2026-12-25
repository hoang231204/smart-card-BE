import { Router } from 'express';
import {
  confirmCashOrder,
  createOrder,
  getOrderById,
  listOrders,
  updateOrderPaymentMethod,
} from '../../controllers/admin/order.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';
import { validateCreateOrder } from '../../validations/admin/order.validation';

const router = Router();

router.use(authenticateJWT);

router.get('/', requirePermission('order_view'), listOrders);
router.post('/', requirePermission('order_create'), validateCreateOrder, createOrder);
router.get('/:id', requirePermission('order_view'), getOrderById);
router.patch('/:id/payment-method', requirePermission('order_create'), updateOrderPaymentMethod);
router.post('/:id/confirm-cash', requirePermission('order_create'), confirmCashOrder);

export default router;
