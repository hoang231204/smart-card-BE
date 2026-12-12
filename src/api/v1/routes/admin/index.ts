import { Router } from 'express';
import apduLogRoutes from './apduLog.routes';
import attendanceRoutes from './attendance.routes';
import auditLogRoutes from './auditLog.routes';
import authRoutes from './auth.routes';
import cardRoutes from './card.routes';
import healthRoutes from './health.routes';
import orderRoutes from './order.routes';
import paymentRoutes from './payment.routes';
import roleRoutes from './role.routes';
import roomRoutes from './room.routes';
import studentRoutes from './student.routes';
import teacherRoutes from './teacher.routes';
import transactionRoutes from './transaction.routes';
import userRoutes from './user.routes';
import walletRoutes from './wallet.routes';
import { adminAuditMiddleware } from '../../middlewares/admin/audit.middleware';

const router = Router();

router.use(adminAuditMiddleware);
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/roles', roleRoutes);
router.use('/apdu-logs', apduLogRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/audit-logs', auditLogRoutes);
router.use('/students', studentRoutes);
router.use('/teachers', teacherRoutes);
router.use('/rooms', roomRoutes);
router.use('/cards', cardRoutes);
router.use('/wallets', walletRoutes);
router.use('/orders', orderRoutes);
router.use('/payments', paymentRoutes);
router.use('/transactions', transactionRoutes);

export default router;
