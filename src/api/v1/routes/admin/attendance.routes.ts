import { Router } from 'express';
import {
  handleCreateAttendanceSession,
  handleCreateClassroom,
  handleDeleteAttendanceSession,
  handleDeleteClassroom,
  handleGetAttendanceSessionDetail,
  handleGetAttendanceSummary,
  handleGetClassroomAttendanceReport,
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
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import { requirePermission } from '../../middlewares/admin/requirePermission.middleware';

const router = Router();

router.use(authenticateJWT);

// Dashboard summary
router.get('/summary', requirePermission('attendance_view'), handleGetAttendanceSummary);

// Classrooms (Tên lớp + Danh sách sinh viên)
router.get('/classrooms', requirePermission('attendance_view'), handleListClassrooms);
router.post('/classrooms', requirePermission('attendance_create'), handleCreateClassroom);
router.get('/classrooms/:id', requirePermission('attendance_view'), handleGetClassroomDetail);
router.get('/classrooms/:id/report', requirePermission('attendance_view'), handleGetClassroomAttendanceReport);
router.put('/classrooms/:id', requirePermission('attendance_edit'), handleUpdateClassroom);
router.patch('/classrooms/:id/status', requirePermission('attendance_edit'), handleUpdateClassroomStatus);
router.post('/classrooms/:id/students/import', requirePermission('attendance_edit'), handleImportClassroomStudents);
router.delete('/classrooms/:id', requirePermission('attendance_delete'), handleDeleteClassroom);

// Attendance sessions inside a classroom (Phòng học, Giờ vào, Giờ ra)
router.post('/classrooms/:id/sessions', requirePermission('attendance_create'), handleCreateAttendanceSession);
router.get('/sessions/:sessionId', requirePermission('attendance_view'), handleGetAttendanceSessionDetail);
router.put('/sessions/:sessionId', requirePermission('attendance_edit'), handleUpdateAttendanceSession);
router.patch('/sessions/:sessionId/status', requirePermission('attendance_edit'), handleUpdateAttendanceSessionStatus);
router.post('/sessions/:sessionId/tap', requirePermission('attendance_edit'), handleTapSessionAttendance);
router.patch('/sessions/:sessionId/students/:studentCode/excuse', requirePermission('attendance_edit'), handleSetStudentExcused);
router.delete('/sessions/:sessionId', requirePermission('attendance_delete'), handleDeleteAttendanceSession);

export default router;
