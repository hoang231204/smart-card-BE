import { Router } from 'express';
import {
  handleCreateAttendanceSession,
  handleCreateClassroom,
  handleDeleteAttendanceSession,
  handleDeleteClassroom,
  handleGetAttendanceSessionDetail,
  handleGetAttendanceSummary,
  handleGetClassroomDetail,
  handleImportClassroomStudents,
  handleListClassrooms,
  handleSetStudentExcused,
  handleTapSessionAttendance,
  handleUpdateAttendanceSession,
  handleUpdateAttendanceSessionStatus,
  handleUpdateClassroom,
  handleUpdateClassroomStatus,
} from '../../controllers/admin/attendance.controller';
import { authenticateJWT, authorizeRoles } from '../../middlewares/admin/auth.middleware';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('ADMIN', 'OPERATOR', 'TEACHER'));

// Dashboard summary
router.get('/summary', handleGetAttendanceSummary);

// Classrooms (Tên lớp + Danh sách sinh viên)
router.get('/classrooms', handleListClassrooms);
router.post('/classrooms', handleCreateClassroom);
router.get('/classrooms/:id', handleGetClassroomDetail);
router.put('/classrooms/:id', handleUpdateClassroom);
router.patch('/classrooms/:id/status', handleUpdateClassroomStatus);
router.post('/classrooms/:id/students/import', handleImportClassroomStudents);
router.delete('/classrooms/:id', handleDeleteClassroom);

// Attendance sessions inside a classroom (Phòng học, Giờ vào, Giờ ra)
router.post('/classrooms/:id/sessions', handleCreateAttendanceSession);
router.get('/sessions/:sessionId', handleGetAttendanceSessionDetail);
router.put('/sessions/:sessionId', handleUpdateAttendanceSession);
router.patch('/sessions/:sessionId/status', handleUpdateAttendanceSessionStatus);
router.post('/sessions/:sessionId/tap', handleTapSessionAttendance);
router.patch('/sessions/:sessionId/students/:studentCode/excuse', handleSetStudentExcused);
router.delete('/sessions/:sessionId', handleDeleteAttendanceSession);

export default router;
