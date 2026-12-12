import { Router } from 'express';
import { changePassword, getMe, login } from '../../controllers/client/auth.controller';
import { authenticateJWT } from '../../middlewares/client/auth.middleware';
import { validateLogin } from '../../validations/client/auth.validation';

const router = Router();

router.post('/login', validateLogin, login);
router.get('/me', authenticateJWT, getMe);
router.post('/change-password', authenticateJWT, changePassword);

export default router;
