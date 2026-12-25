import { Router } from 'express';
import {
  handleGetPaymentMethodSettings,
  handleUpdatePaymentMethodSettings,
} from '../../controllers/admin/settings.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';

const router = Router();
router.use(authenticateJWT);

router.get('/payment-methods', handleGetPaymentMethodSettings);
router.put('/payment-methods', handleUpdatePaymentMethodSettings);

export default router;
