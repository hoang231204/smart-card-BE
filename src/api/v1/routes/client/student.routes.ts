import { Router } from 'express';
import {
  getMyStudentProfile,
  getStudentProfile,
} from '../../controllers/client/student.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.use(authenticateClient);

router.get('/me', getMyStudentProfile);
router.get('/:studentId/profile', getStudentProfile);

export default router;
