import { Router } from 'express';
import { handleGetMyWallet } from '../../controllers/client/wallet.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.use(authenticateClient);

router.get('/me', handleGetMyWallet);

export default router;
