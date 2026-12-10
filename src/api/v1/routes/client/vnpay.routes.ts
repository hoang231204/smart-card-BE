import { Router } from 'express';
import {
  handleCreateVnpayDeposit,
  handleGetVnpayStatus,
  handleManualReconcile,
  handleVnpayIpnRoute,
  handleVnpayReturnRoute,
  verifyVnpayIpnWhitelist,
} from '../../controllers/client/vnpay.controller';
import { authenticateJWT } from '../../middlewares/client/auth.middleware';

const router = Router();

// Public callbacks from VNPay
router.get('/return', handleVnpayReturnRoute);
router.get('/ipn', verifyVnpayIpnWhitelist, handleVnpayIpnRoute);

// Authenticated endpoints (Student / Admin / Operator — role enforced per controller)
router.post('/create-deposit', authenticateJWT, handleCreateVnpayDeposit);
router.get('/status/:txnRef', authenticateJWT, handleGetVnpayStatus);
router.post('/reconcile', authenticateJWT, handleManualReconcile);

export default router;
