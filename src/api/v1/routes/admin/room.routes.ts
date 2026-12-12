import { Router } from 'express';
import {
  handleCreateRoom,
  handleDeleteRoom,
  handleListRooms,
  handleUpdateRoom,
  handleUpdateRoomStatus,
} from '../../controllers/admin/room.controller';
import { authenticateJWT, authorizeRoles } from '../../middlewares/admin/auth.middleware';

const router = Router();

router.use(authenticateJWT);

router.get('/', authorizeRoles('ADMIN', 'OPERATOR', 'TEACHER'), handleListRooms);
router.post('/', authorizeRoles('ADMIN'), handleCreateRoom);
router.put('/:id', authorizeRoles('ADMIN'), handleUpdateRoom);
router.patch('/:id/status', authorizeRoles('ADMIN'), handleUpdateRoomStatus);
router.delete('/:id', authorizeRoles('ADMIN'), handleDeleteRoom);

export default router;
