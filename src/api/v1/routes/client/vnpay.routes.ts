import { Router } from 'express';
import {
  handleCreateVnpayDeposit,
  handleGetVnpayStatus,
  handleManualReconcile,
  handleVnpayIpnRoute,
  handleVnpayReturnRoute,
  verifyVnpayIpnWhitelist,
} from '../../controllers/client/vnpay.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

// Public callbacks from VNPay
router.get('/return', handleVnpayReturnRoute);
router.get('/ipn', verifyVnpayIpnWhitelist, handleVnpayIpnRoute);

// Authenticated endpoints (Student / Admin / Operator)
router.post('/create-deposit', authenticateClient, handleCreateVnpayDeposit);
router.get('/status/:txnRef', authenticateClient, handleGetVnpayStatus);
router.post('/reconcile', authenticateClient, handleManualReconcile);

export default router;
