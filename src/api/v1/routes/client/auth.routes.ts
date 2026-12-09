import { Router } from 'express';
import { getMe, login } from '../../controllers/client/auth.controller';
import { authenticateJWT } from '../../middlewares/client/auth.middleware';
import { validateLogin } from '../../validations/client/auth.validation';

const router = Router();

router.post('/login', validateLogin, login);
router.get('/me', authenticateJWT, getMe);

export default router;
