import { Router } from 'express';
import {
  handleCreateFaculty,
  handleCreateMajor,
  handleCreateStudentClass,
  handleDeleteFaculty,
  handleDeleteMajor,
  handleDeleteStudentClass,
  handleListFaculties,
  handleUpdateFaculty,
  handleUpdateFacultyStatus,
  handleUpdateMajor,
  handleUpdateStudentClass,
} from '../../controllers/admin/faculty.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import {
  requireAnyPermission,
  requirePermission,
} from '../../middlewares/admin/requirePermission.middleware';

const router = Router();

router.use(authenticateJWT);

router.get(
  '/',
  requireAnyPermission(
    'faculty_view',
    'student_view',
    'student_create',
    'student_edit',
    'teacher_view',
    'teacher_create',
    'teacher_edit'
  ),
  handleListFaculties
);

// Faculties
router.post('/', requirePermission('faculty_create'), handleCreateFaculty);
router.put('/:id', requirePermission('faculty_edit'), handleUpdateFaculty);
router.patch('/:id/status', requirePermission('faculty_edit'), handleUpdateFacultyStatus);
router.delete('/:id', requirePermission('faculty_delete'), handleDeleteFaculty);

// Majors under a Faculty
router.post('/:facultyId/majors', requirePermission('faculty_edit'), handleCreateMajor);
router.put('/majors/:id', requirePermission('faculty_edit'), handleUpdateMajor);
router.delete('/majors/:id', requirePermission('faculty_delete'), handleDeleteMajor);

// Student Classes under a Major
router.post('/majors/:majorId/classes', requirePermission('faculty_edit'), handleCreateStudentClass);
router.put('/classes/:id', requirePermission('faculty_edit'), handleUpdateStudentClass);
router.delete('/classes/:id', requirePermission('faculty_delete'), handleDeleteStudentClass);

export default router;
