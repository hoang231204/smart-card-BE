import { Router } from 'express';
import {
  handleChangePin,
  handleClearCardPhoto,
  handleDeleteCard,
  handleGetCardById,
  handleGetPinStatus,
  handleIssueCard,
  handleListCards,
  handleReadCardOnChip,
  handleReissueCard,
  handleResetCard,
  handleResetCardPin,
  handleRetryProvisionCard,
  handleScanCard,
  handleTerminateSession,
  handleUpdateCardPhoto,
  handleUpdateCardProfile,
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

// Card listing & detail (UC05)
router.get('/', requirePermission('card_view'), handleListCards);
router.get('/:id', requirePermission('card_view'), handleGetCardById);
router.get('/:id/on-card', requirePermission('card_view'), handleReadCardOnChip);

// Admin card management
router.post('/issue', requirePermission('card_create'), validateIssueCard, handleIssueCard);
router.post('/:id/retry-provision', requirePermission('card_create'), handleRetryProvisionCard);
router.post('/:id/reissue', requirePermission('card_create'), handleReissueCard);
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

// Card PIN & security (UC06/UC07)
router.post('/:id/verify-pin', requirePermission('card_edit'), validateVerifyPin, handleVerifyPin);
router.post('/:id/change-pin', requirePermission('card_edit'), validateChangePin, handleChangePin);
router.post('/:id/reset-pin', requirePermission('card_edit'), handleResetCardPin);
router.get('/:id/pin-status', requirePermission('card_view'), handleGetPinStatus);

// On-card profile & photo sync (UC08)
router.put('/:id/profile', requirePermission('card_edit'), validateVerifyPin, handleUpdateCardProfile);
router.put('/:id/photo', requirePermission('card_edit'), validateVerifyPin, handleUpdateCardPhoto);
router.delete('/:id/photo', requirePermission('card_edit'), validateVerifyPin, handleClearCardPhoto);

export default router;
