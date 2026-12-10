import { Router } from 'express';
import { listTransactions } from '../../controllers/client/transaction.controller';
import { handleGetMyWallet } from '../../controllers/client/wallet.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.use(authenticateClient);

router.get('/me', handleGetMyWallet);
router.get('/me/transactions', listTransactions);

export default router;
