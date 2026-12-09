import { Request, Response } from 'express';
import { Op, WhereOptions } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { Order } from '../../models';
import { getDataInPageAndFields, getPayload } from '../../utils/queryPagination';

const ORDER_LIST_SCHEMA = {
  properties: {
    status: 'status',
    studentId: 'studentId',
    staffId: 'staffId',
    orderCode: 'orderCode',
    description: 'description',
  },
  intArgs: ['staffId'],
  allowedSortFields: ['id', 'orderCode', 'totalAmount', 'status', 'createdAt', 'updatedAt'],
};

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

/**
 * GET /api/v1/admin/orders & GET /api/v1/orders
 * Supports pagination (page, per_page), filtering (query params & filtered=field|val),
 * keyword search (search), date range (fromDate, toDate), sorting (sort),
 * field selection (fields), and data_field toggle.
 */
export async function listOrders(req: Request, res: Response): Promise<void> {
  const payload = getPayload(req.query as Record<string, unknown>, ORDER_LIST_SCHEMA.properties, {
    intArgs: ORDER_LIST_SCHEMA.intArgs,
  });

  const extraFilters: WhereOptions[] = [];

  if (req.user?.role === 'STUDENT') {
    if (!req.user.studentId) {
      throw new AppError('Student profile not linked to this account', 403, 'FORBIDDEN');
    }
    extraFilters.push({ studentId: req.user.studentId });
  }

  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (search) {
    extraFilters.push({
      [Op.or]: [
        { orderCode: { [Op.like]: `%${search}%` } },
        { description: { [Op.like]: `%${search}%` } },
      ],
    });
  }

  const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
  if (fromDate || toDate) {
    const dateCond: Record<symbol, Date> = {};
    if (fromDate) dateCond[Op.gte] = new Date(fromDate);
    if (toDate) dateCond[Op.lte] = new Date(toDate);
    extraFilters.push({ createdAt: dateCond });
  }

  const additionFilter: WhereOptions | undefined =
    extraFilters.length === 0
      ? undefined
      : extraFilters.length === 1
        ? extraFilters[0]
        : { [Op.and]: extraFilters };

  const ret = await getDataInPageAndFields({
    model: Order,
    modelName: 'orders',
    payload,
    requestQuery: req.query as Record<string, unknown>,
    toDictFunc: serializeOrder,
    additionFilter,
    extraSort: req.query.sort ? undefined : ['-createdAt'],
    allowedSortFields: ORDER_LIST_SCHEMA.allowedSortFields,
  });

  res.status(200).json(ret);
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
