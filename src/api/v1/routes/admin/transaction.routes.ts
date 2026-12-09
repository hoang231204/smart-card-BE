import { Router } from 'express';
import {
  deleteTransaction,
  listTransactions,
} from '../../controllers/admin/transaction.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';

const router = Router();

router.use(authenticateJWT);

router.get('/', requirePermission('transaction_view'), listTransactions);
router.delete('/:id', requirePermission('transaction_delete'), deleteTransaction);

export default router;
