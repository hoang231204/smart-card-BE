import { Router } from 'express';
import { createOrder, getOrderById, listOrders } from '../../controllers/client/order.controller';
import { authenticateClient } from '../../middlewares/client/auth.middleware';
import { validateCreateOrder } from '../../validations/client/order.validation';

const router = Router();

router.use(authenticateClient);

router.get('/', listOrders);
router.post('/', validateCreateOrder, createOrder);
router.get('/:id', getOrderById);

export default router;
