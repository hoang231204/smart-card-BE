import { Router } from 'express';
import {
  createStudent,
  deleteStudent,
  getStudentProfile,
  listStudents,
  resetStudentPassword,
  updateStudent,
  updateStudentStatus,
} from '../../controllers/admin/student.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';
import {
  validateCreateStudent,
  validateUpdateStudent,
  validateUpdateStudentStatus,
} from '../../validations/admin/student.validation';

const router = Router();

router.use(authenticateJWT);

router.get('/', requirePermission('student_view'), listStudents);
router.post('/', requirePermission('student_create'), validateCreateStudent, createStudent);
router.put('/:studentId', requirePermission('student_edit'), validateUpdateStudent, updateStudent);
router.patch(
  '/:studentId/status',
  requirePermission('student_edit'),
  validateUpdateStudentStatus,
  updateStudentStatus
);
router.patch(
  '/:studentId/password',
  requirePermission('student_edit'),
  resetStudentPassword
);
router.delete('/:studentId', requirePermission('student_delete'), deleteStudent);
router.get('/:studentId/profile', requirePermission('student_view'), getStudentProfile);

export default router;
