import { Router } from 'express';
import {
  handleListMyStudentAttendances,
  handleRequestMyExcuse,
  handleTapMyAttendance,
} from '../../controllers/admin/attendance.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';

const router = Router();

router.get('/me', authenticateClient, handleListMyStudentAttendances);
router.post('/sessions/:sessionId/tap', authenticateClient, handleTapMyAttendance);
router.post('/sessions/:sessionId/request-excuse', authenticateClient, handleRequestMyExcuse);

export default router;
