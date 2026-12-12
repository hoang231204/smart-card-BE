import { Router } from 'express';
import {
  handleCreateRoom,
  handleDeleteRoom,
  handleListRooms,
  handleUpdateRoom,
  handleUpdateRoomStatus,
} from '../../controllers/admin/room.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import {
  requireAnyPermission,
  requirePermission,
} from '../../middlewares/admin/requirePermission.middleware';

const router = Router();

router.use(authenticateJWT);

router.get(
  '/',
  requireAnyPermission('room_view', 'attendance_view', 'attendance_create', 'attendance_edit'),
  handleListRooms
);
router.post('/', requirePermission('room_create'), handleCreateRoom);
router.put('/:id', requirePermission('room_edit'), handleUpdateRoom);
router.patch('/:id/status', requirePermission('room_edit'), handleUpdateRoomStatus);
router.delete('/:id', requirePermission('room_delete'), handleDeleteRoom);

export default router;
