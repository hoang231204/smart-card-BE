import { Router } from 'express';
import { getHealth } from '../../controllers/client/health.controller';

const router = Router();

router.get('/', getHealth);

export default router;
