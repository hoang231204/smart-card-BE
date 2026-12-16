import { Router } from 'express';
import {
  decryptMyProfileWithPin,
  getMyStudentProfile,
  getStudentProfile,
} from '../../controllers/client/student.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.use(authenticateClient);

router.get('/me', getMyStudentProfile);
router.get('/:studentId/profile', getStudentProfile);
router.post('/:studentId/profile/decrypt', decryptMyProfileWithPin);

export default router;
