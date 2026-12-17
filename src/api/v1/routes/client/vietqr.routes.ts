import { Router } from 'express';
import {
  handleAdminConfirmVietqr,
  handleCreateVietqrDeposit,
  handleGetVietqrStatus,
  handleSepayWebhookRoute,
} from '../../controllers/client/vietqr.controller';
import { authenticateJWT } from '../../middlewares/client/auth.middleware';

const router = Router();

// Public webhook callback from SePay (authenticated via Authorization: Apikey <SEPAY_WEBHOOK_API_KEY>)
router.post('/webhook', handleSepayWebhookRoute);

// Authenticated endpoints (Student / Admin / Operator)
router.post('/create-deposit', authenticateJWT, handleCreateVietqrDeposit);
router.get('/status/:txnRef', authenticateJWT, handleGetVietqrStatus);
router.post('/:txnRef/confirm', authenticateJWT, handleAdminConfirmVietqr);

export default router;
