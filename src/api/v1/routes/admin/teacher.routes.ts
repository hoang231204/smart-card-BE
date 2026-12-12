import { Router } from 'express';
import {
  handleCreateTeacher,
  handleDeleteTeacher,
  handleListTeachers,
  handleUpdateTeacher,
  handleUpdateTeacherStatus,
} from '../../controllers/admin/teacher.controller';
import { authenticateJWT, authorizeRoles } from '../../middlewares/admin/auth.middleware';

const router = Router();

router.use(authenticateJWT);

router.get('/', authorizeRoles('ADMIN', 'OPERATOR', 'TEACHER'), handleListTeachers);
router.post('/', authorizeRoles('ADMIN'), handleCreateTeacher);
router.put('/:id', authorizeRoles('ADMIN'), handleUpdateTeacher);
router.patch('/:id/status', authorizeRoles('ADMIN'), handleUpdateTeacherStatus);
router.delete('/:id', authorizeRoles('ADMIN'), handleDeleteTeacher);

export default router;
