import { Router } from 'express';
import { getStudentProfile } from '../../controllers/client/student.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.use(authenticateClient);

router.get('/:studentId/profile', getStudentProfile);

export default router;
