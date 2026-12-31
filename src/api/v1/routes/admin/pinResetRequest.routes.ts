import { Router } from 'express';
import {
  handleApprovePinResetRequest,
  handleListAdminPinResetRequests,
  handleRejectPinResetRequest,
} from '../../controllers/admin/pinResetRequest.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';

const router = Router();
router.use(authenticateJWT);

router.get('/', requirePermission('card_view'), handleListAdminPinResetRequests);
router.post('/:id/approve', requirePermission('card_edit'), handleApprovePinResetRequest);
router.post('/:id/reject', requirePermission('card_edit'), handleRejectPinResetRequest);

export default router;
