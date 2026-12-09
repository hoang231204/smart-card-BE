import { Router } from 'express';
import { getMe, login } from '../../controllers/admin/auth.controller';
import { authenticateJWT, requireAdminOrOperator } from '../../middlewares/admin/auth.middleware';
import { validateLogin } from '../../validations/admin/auth.validation';

const router = Router();

router.post('/login', validateLogin, login);
router.get('/me', authenticateJWT, requireAdminOrOperator, getMe);

export default router;
