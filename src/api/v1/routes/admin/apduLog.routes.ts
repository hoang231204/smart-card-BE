import { Router } from 'express';
import { listApduLogs } from '../../controllers/admin/apduLog.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';

const router = Router();

router.use(authenticateJWT);

router.get('/', requirePermission('apdu_log_view'), listApduLogs);

export default router;
