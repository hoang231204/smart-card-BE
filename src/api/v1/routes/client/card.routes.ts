import { Router } from 'express';
import {
  handleChangePin,
  handleGetCardById,
  handleGetPinStatus,
  handleListCards,
  handleResetCard,
  handleScanCard,
  handleVerifyPin,
} from '../../controllers/client/card.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';
import {
  validateChangePin,
  validateResetCard,
  validateVerifyPin,
} from '../../validations/client/card.validation';

const router = Router();

router.use(authenticateClient);

router.get('/', handleListCards);
router.get('/:id', handleGetCardById);
router.post('/:id/scan', handleScanCard);
router.post('/:id/reset', validateResetCard, handleResetCard);
router.post('/:id/verify-pin', validateVerifyPin, handleVerifyPin);
router.post('/:id/change-pin', validateChangePin, handleChangePin);
router.get('/:id/pin-status', handleGetPinStatus);

export default router;
