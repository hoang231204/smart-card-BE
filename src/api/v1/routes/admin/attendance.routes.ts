import { Router } from 'express';
import {
  handleCreateClassroom,
  handleDeleteClassroom,
  handleGetClassroomDetail,
  handleImportClassroomStudents,
  handleListClassrooms,
  handleTapClassroomAttendance,
} from '../../controllers/admin/attendance.controller';
import { authenticateJWT, authorizeRoles } from '../../middlewares/admin/auth.middleware';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('ADMIN', 'OPERATOR', 'TEACHER'));

router.get('/classrooms', handleListClassrooms);
router.post('/classrooms', handleCreateClassroom);
router.get('/classrooms/:id', handleGetClassroomDetail);
router.post('/classrooms/:id/students/import', handleImportClassroomStudents);
router.post('/classrooms/:id/tap', handleTapClassroomAttendance);
router.delete('/classrooms/:id', handleDeleteClassroom);

export default router;
