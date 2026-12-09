import { Router } from 'express';
import {
  handleChangePin,
  handleDeleteCard,
  handleGetCardById,
  handleGetPinStatus,
  handleIssueCard,
  handleListCards,
  handleResetCard,
  handleRetryProvisionCard,
  handleScanCard,
  handleTerminateSession,
  handleUpdateCardStatus,
  handleVerifyPin,
} from '../../controllers/admin/card.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';
import {
  validateChangePin,
  validateIssueCard,
  validateResetCard,
  validateUpdateCardStatus,
  validateVerifyPin,
} from '../../validations/admin/card.validation';

const router = Router();

router.use(authenticateJWT);

// Card listing & detail
router.get('/', requirePermission('card_view'), handleListCards);
router.get('/:id', requirePermission('card_view'), handleGetCardById);

// Admin card management
router.post('/issue', requirePermission('card_create'), validateIssueCard, handleIssueCard);
router.post('/:id/retry-provision', requirePermission('card_create'), handleRetryProvisionCard);
router.patch(
  '/:id/status',
  requirePermission('card_edit'),
  validateUpdateCardStatus,
  handleUpdateCardStatus
);
router.delete('/:id', requirePermission('card_delete'), handleDeleteCard);
router.delete('/:id/session', requirePermission('card_delete'), handleTerminateSession);

// Card scanning & session reset
router.post('/:id/scan', requirePermission('card_edit'), handleScanCard);
router.post('/:id/reset', requirePermission('card_edit'), validateResetCard, handleResetCard);

// Card PIN & security
router.post('/:id/verify-pin', requirePermission('card_edit'), validateVerifyPin, handleVerifyPin);
router.post('/:id/change-pin', requirePermission('card_edit'), validateChangePin, handleChangePin);
router.get('/:id/pin-status', requirePermission('card_view'), handleGetPinStatus);

export default router;
