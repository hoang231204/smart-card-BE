import { Router } from 'express';
import attendanceRoutes from './attendance.routes';
import authRoutes from './auth.routes';
import cardRoutes from './card.routes';
import healthRoutes from './health.routes';
import orderRoutes from './order.routes';
import paymentRoutes from './payment.routes';
import studentRoutes from './student.routes';
import transactionRoutes from './transaction.routes';
import vietqrRoutes from './vietqr.routes';
import vnpayRoutes from './vnpay.routes';
import walletRoutes from './wallet.routes';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/students', studentRoutes);
router.use('/cards', cardRoutes);
router.use('/wallets', walletRoutes);
router.use('/orders', orderRoutes);
router.use('/payments/vnpay', vnpayRoutes);
router.use('/payments/vietqr', vietqrRoutes);
router.use('/payments', paymentRoutes);
router.use('/transactions', transactionRoutes);

export default router;
