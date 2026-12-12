import { Router } from 'express';
import {
  handleCreateTeacher,
  handleDeleteTeacher,
  handleListTeachers,
  handleUpdateTeacher,
  handleUpdateTeacherStatus,
} from '../../controllers/admin/teacher.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import {
  requireAnyPermission,
  requirePermission,
} from '../../middlewares/admin/requirePermission.middleware';

const router = Router();

router.use(authenticateJWT);

router.get(
  '/',
  requireAnyPermission('teacher_view', 'attendance_view', 'attendance_create', 'attendance_edit'),
  handleListTeachers
);
router.post('/', requirePermission('teacher_create'), handleCreateTeacher);
router.put('/:id', requirePermission('teacher_edit'), handleUpdateTeacher);
router.patch('/:id/status', requirePermission('teacher_edit'), handleUpdateTeacherStatus);
router.delete('/:id', requirePermission('teacher_delete'), handleDeleteTeacher);

export default router;
