import { Router } from 'express';
import {
  handleListMyStudentAttendances,
  handleTapMyAttendance,
} from '../../controllers/admin/attendance.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.get('/me', authenticateClient, handleListMyStudentAttendances);
router.post('/sessions/:sessionId/tap', authenticateClient, handleTapMyAttendance);

export default router;
