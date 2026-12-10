import { Router } from 'express';
import {
  handleConfirmPayment,
  handleGetPaymentStatus,
  handleInitiatePayment,
} from '../../controllers/client/payment.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';
import {
  validateConfirmPayment,
  validateInitiatePayment,
} from '../../validations/client/payment.validation';

const router = Router();

router.use(authenticateClient);

router.post('/initiate', validateInitiatePayment, handleInitiatePayment);
router.post('/confirm', validateConfirmPayment, handleConfirmPayment);
router.get('/:paymentId', handleGetPaymentStatus);

export default router;
