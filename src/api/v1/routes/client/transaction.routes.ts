import { Router } from 'express';
import { listTransactions } from '../../controllers/client/transaction.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.use(authenticateClient);

router.get('/', listTransactions);

export default router;
