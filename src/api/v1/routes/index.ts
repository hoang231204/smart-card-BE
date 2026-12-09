import { Router } from 'express';
import adminRoutes from './admin';
import clientRoutes from './client';

const router = Router();

router.use('/admin', adminRoutes);
router.use('/', clientRoutes);

export default router;
