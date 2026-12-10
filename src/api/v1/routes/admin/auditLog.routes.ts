import { Router } from 'express';
import { handleListAuditLogs } from '../../controllers/admin/auditLog.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';

const router = Router();

router.use(authenticateJWT);

router.get('/', requirePermission('apdu_log_view'), handleListAuditLogs);

export default router;
