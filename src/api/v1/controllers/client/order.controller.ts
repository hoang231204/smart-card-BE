import { Request, Response } from 'express';
import { Op, WhereOptions } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { Order, Student } from '../../models';
import { getDataInPageAndFields, getPayload } from '../../utils/queryPagination';
import { safeDecryptProfile } from './student.controller';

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

function serializeOrder(order: Order, studentNameMap?: Map<string, string>) {
  const key = order.studentId?.trim().toUpperCase();
  const studentName = key ? (studentNameMap?.get(key) ?? null) : null;
  return {
    id: Number(order.id),
    orderCode: order.orderCode,
    staffId: Number(order.staffId),
    studentId: order.studentId,
    studentName,
    totalAmount: Number(order.totalAmount),
    description: order.description ?? null,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

async function buildStudentNameMap(studentIds: Array<string | null | undefined>): Promise<Map<string, string>> {
  const uniqueIds = Array.from(
    new Set(studentIds.map((id) => id?.trim()).filter((id): id is string => Boolean(id)))
  );
  if (uniqueIds.length === 0) return new Map();
  const students = await Student.findAll({
    where: { studentId: { [Op.in]: uniqueIds } },
  });
  const map = new Map<string, string>();
  for (const s of students) {
    const profile = safeDecryptProfile(s);
    map.set(s.studentId.trim().toUpperCase(), profile.fullName || s.studentId);
  }
  return map;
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
    toDictFunc: (o: Order) => serializeOrder(o),
    additionFilter,
    extraSort: req.query.sort ? undefined : ['-createdAt'],
    allowedSortFields: ORDER_LIST_SCHEMA.allowedSortFields,
  });

  const retObj = ret as Record<string, unknown>;
  const rawList = Array.isArray(retObj.orders)
    ? retObj.orders
    : Array.isArray(retObj.data)
      ? retObj.data
      : [];
  const orderItems = rawList as Array<{ studentId?: string | null; studentName?: string | null }>;
  const nameMap = await buildStudentNameMap(orderItems.map((o) => o.studentId));
  for (const item of orderItems) {
    const key = item.studentId?.trim().toUpperCase();
    if (key) {
      item.studentName = nameMap.get(key) ?? null;
    }
  }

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

  const nameMap = await buildStudentNameMap([order.studentId]);
  res.status(201).json({
    success: true,
    data: serializeOrder(order, nameMap),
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

  const nameMap = await buildStudentNameMap([order.studentId]);
  res.status(200).json({ success: true, data: serializeOrder(order, nameMap) });
}
