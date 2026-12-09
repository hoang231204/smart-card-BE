import { Request, Response } from 'express';
import { WhereOptions } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { Order } from '../../models';

function serializeOrder(order: Order) {
  return {
    id: Number(order.id),
    orderCode: order.orderCode,
    staffId: Number(order.staffId),
    studentId: order.studentId,
    totalAmount: Number(order.totalAmount),
    description: order.description ?? null,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export async function listOrders(req: Request, res: Response): Promise<void> {
  const { status, studentId } = req.query as { status?: string; studentId?: string };
  const where: WhereOptions = {};

  if (req.user?.role === 'STUDENT') {
    if (!req.user.studentId) {
      throw new AppError('Student profile not linked to this account', 403, 'FORBIDDEN');
    }
    where.studentId = req.user.studentId;
  } else if (studentId) {
    where.studentId = studentId;
  }

  if (
    status === 'PENDING' ||
    status === 'PAID' ||
    status === 'FAILED' ||
    status === 'CANCELLED'
  ) {
    where.status = status;
  }

  const orders = await Order.findAll({
    where,
    order: [['createdAt', 'DESC']],
  });

  res.status(200).json({
    success: true,
    data: orders.map(serializeOrder),
  });
}

export async function createOrder(req: Request, res: Response): Promise<void> {
  const body = req.body as {
    studentId?: string | null;
    amount?: number;
    totalAmount?: number;
    description?: string | null;
  };

  const resolvedAmount = Number(body.totalAmount ?? body.amount);
  if (!Number.isInteger(resolvedAmount) || resolvedAmount < 1) {
    throw new AppError('amount (or totalAmount) must be a positive integer', 400, 'INVALID_REQUEST');
  }

  const studentId =
    req.user?.role === 'STUDENT'
      ? (req.user.studentId ?? null)
      : (body.studentId?.trim() || null);
  const description = body.description ? body.description.trim().slice(0, 255) : null;
  const orderCode = `ORD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

  const order = await Order.create({
    orderCode,
    staffId: req.user!.userId,
    studentId,
    totalAmount: resolvedAmount,
    description,
    status: 'PENDING',
  });

  res.status(201).json({
    success: true,
    data: serializeOrder(order),
  });
}

export async function getOrderById(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  const order = await Order.findByPk(id);

  if (!order) {
    throw new AppError(`Order not found: ${id}`, 404, 'ORDER_NOT_FOUND');
  }

  if (
    req.user?.role === 'STUDENT' &&
    order.studentId &&
    order.studentId !== req.user.studentId
  ) {
    throw new AppError('Forbidden', 403, 'FORBIDDEN');
  }

  res.status(200).json({ success: true, data: serializeOrder(order) });
}
