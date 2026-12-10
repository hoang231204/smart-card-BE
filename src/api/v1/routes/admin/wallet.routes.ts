import { Router } from 'express';
import {
  handleAdminTopUp,
  handleDeleteWallet,
  handleListWallets,
  handleListWalletTransactions,
  handleUpdateWalletStatus,
} from '../../controllers/admin/wallet.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';
import {
  validateAdminTopUp,
  validateUpdateWalletStatus,
} from '../../validations/admin/wallet.validation';

const router = Router();

router.use(authenticateJWT);

router.get('/', requirePermission('wallet_view'), handleListWallets);
router.get('/:id/transactions', requirePermission('wallet_view'), handleListWalletTransactions);
router.post('/top-up', requirePermission('wallet_topup'), validateAdminTopUp, handleAdminTopUp);
router.patch(
  '/:id/status',
  requirePermission('wallet_edit'),
  validateUpdateWalletStatus,
  handleUpdateWalletStatus
);
router.delete('/:id', requirePermission('wallet_delete'), handleDeleteWallet);

export default router;
