import { Router } from 'express';
import { handleListMyStudentAttendances } from '../../controllers/admin/attendance.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.get('/me', authenticateClient, handleListMyStudentAttendances);

export default router;
