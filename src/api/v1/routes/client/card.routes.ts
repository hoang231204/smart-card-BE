import { Router } from 'express';
import {
  handleChangePin,
  handleClearCardPhoto,
  handleGetCardById,
  handleGetPinStatus,
  handleListCards,
  handleReadCardOnChip,
  handleResetCard,
  handleScanCard,
  handleUnlockCardDetails,
  handleUpdateCardPhoto,
  handleUpdateCardProfile,
  handleVerifyPin,
} from '../../controllers/client/card.controller';
import {
  handleCreatePinResetRequest,
  handleListMyPinResetRequests,
} from '../../controllers/admin/pinResetRequest.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';
import {
  validateChangePin,
  validateResetCard,
  validateVerifyPin,
} from '../../validations/client/card.validation';

const router = Router();

router.use(authenticateClient);

router.get('/', handleListCards);
router.post('/pin-reset-requests', handleCreatePinResetRequest);
router.get('/pin-reset-requests/me', handleListMyPinResetRequests);
router.get('/:id', handleGetCardById);
router.get('/:id/on-card', handleReadCardOnChip);
router.post('/:id/scan', handleScanCard);
router.post('/:id/reset', validateResetCard, handleResetCard);
router.post('/:id/verify-pin', validateVerifyPin, handleVerifyPin);
router.post('/:id/unlock-details', validateVerifyPin, handleUnlockCardDetails);
router.post('/:id/change-pin', validateChangePin, handleChangePin);
router.get('/:id/pin-status', handleGetPinStatus);
router.put('/:id/profile', validateVerifyPin, handleUpdateCardProfile);
router.put('/:id/photo', validateVerifyPin, handleUpdateCardPhoto);
router.delete('/:id/photo', validateVerifyPin, handleClearCardPhoto);

export default router;
