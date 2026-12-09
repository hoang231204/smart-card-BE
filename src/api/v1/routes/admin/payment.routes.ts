import { Router } from 'express';
import {
  handleConfirmPayment,
  handleInitiatePayment,
} from '../../controllers/admin/payment.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';
import {
  validateConfirmPayment,
  validateInitiatePayment,
} from '../../validations/admin/payment.validation';

const router = Router();

router.use(authenticateJWT);

router.post(
  '/initiate',
  requirePermission('payment_create'),
  validateInitiatePayment,
  handleInitiatePayment
);
router.post(
  '/confirm',
  requirePermission('payment_create'),
  validateConfirmPayment,
  handleConfirmPayment
);

export default router;
