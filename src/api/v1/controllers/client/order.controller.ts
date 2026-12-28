import { Request, Response } from 'express';
import { Op, WhereOptions } from 'sequelize';
import { env } from '../../../../config/env';
import { AppError } from '../../middlewares/errorHandler';
import { AuditLog, Order, Product, Student } from '../../models';
import { OrderPaymentMethod } from '../../models/Order';
import { getDataInPageAndFields, getPayload } from '../../utils/queryPagination';
import {
  buildOrderVietqrTransferContent,
  buildVietqrImageUrl,
  generateOrderVietqrRef,
} from '../../utils/vietqr.util';
import { getPaymentMethodSettingsData } from '../admin/settings.controller';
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
  const paymentMethod = (order.paymentMethod ?? 'SMART_CARD_WALLET') as OrderPaymentMethod;
  return {
    id: Number(order.id),
    orderCode: order.orderCode,
    staffId: Number(order.staffId),
    studentId: order.studentId,
    studentName,
    totalAmount: Number(order.totalAmount),
    description: order.description ?? null,
    status: order.status,
    paymentMethod,
    productId: order.productId !== null && order.productId !== undefined ? Number(order.productId) : null,
    quantity: Number(order.quantity ?? 1),
    vietqrRef: order.vietqrRef ?? null,
    vietqrTransferContent: order.vietqrTransferContent ?? null,
    vietqrUrl: order.vietqrUrl ?? null,
    vietqrBankId: paymentMethod === 'VIETQR_SEPAY' ? (env.vietqr.bankId || null) : null,
    vietqrAccountNo: paymentMethod === 'VIETQR_SEPAY' ? (env.vietqr.accountNo || null) : null,
    vietqrAccountName:
      paymentMethod === 'VIETQR_SEPAY'
        ? (env.vietqr.accountName || env.vietqr.accountNo || null)
        : null,
    paidAt: order.paidAt ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function buildOrderVietqrFields(amount: number): {
  vietqrRef: string;
  vietqrTransferContent: string;
  vietqrUrl: string;
} {
  if (!env.vietqr.bankId || !env.vietqr.accountNo) {
    throw new AppError(
      'VietQR chưa được cấu hình (thiếu VIETQR_BANK_ID hoặc VIETQR_ACCOUNT_NO trong .env).',
      500,
      'VIETQR_NOT_CONFIGURED'
    );
  }
  const vietqrRef = generateOrderVietqrRef();
  const vietqrTransferContent = buildOrderVietqrTransferContent(vietqrRef);
  const vietqrUrl = buildVietqrImageUrl({
    bankId: env.vietqr.bankId,
    accountNo: env.vietqr.accountNo,
    accountName: env.vietqr.accountName,
    template: env.vietqr.template,
    amount,
    transferContent: vietqrTransferContent,
  });
  return { vietqrRef, vietqrTransferContent, vietqrUrl };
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

  const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate.trim() : undefined;
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate.trim() : undefined;
  if (fromDate || toDate) {
    const dateCond: Record<symbol, Date> = {};
    if (fromDate) {
      dateCond[Op.gte] = /^\d{4}-\d{2}-\d{2}$/.test(fromDate)
        ? new Date(`${fromDate}T00:00:00.000+07:00`)
        : new Date(fromDate);
    }
    if (toDate) {
      dateCond[Op.lte] = /^\d{4}-\d{2}-\d{2}$/.test(toDate)
        ? new Date(`${toDate}T23:59:59.999+07:00`)
        : new Date(toDate);
    }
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
    productId?: number | string | null;
    quantity?: number | string;
    items?: Array<{ productId: number | string; quantity: number | string }>;
    paymentMethod?: OrderPaymentMethod;
    description?: string | null;
  };

  const methodSettings = await getPaymentMethodSettingsData();
  const requestedMethod: OrderPaymentMethod =
    body.paymentMethod === 'VIETQR_SEPAY'
      ? 'VIETQR_SEPAY'
      : body.paymentMethod === 'CASH'
        ? 'CASH'
        : 'SMART_CARD_WALLET';

  if (requestedMethod === 'SMART_CARD_WALLET' && !methodSettings.smartCardWallet) {
    throw new AppError(
      'Phương thức thanh toán qua Ví thẻ sinh viên đang bị tắt trong Cấu hình.',
      400,
      'PAYMENT_METHOD_DISABLED'
    );
  }
  if (requestedMethod === 'VIETQR_SEPAY' && !methodSettings.vietqrSepay) {
    throw new AppError(
      'Phương thức thanh toán trực tiếp VietQR (SePay) đang bị tắt trong Cấu hình.',
      400,
      'PAYMENT_METHOD_DISABLED'
    );
  }
  if (requestedMethod === 'CASH' && !methodSettings.cash) {
    throw new AppError(
      'Phương thức thanh toán tiền mặt đang bị tắt trong Cấu hình.',
      400,
      'PAYMENT_METHOD_DISABLED'
    );
  }

  let resolvedProductId: number | null = null;
  let resolvedQuantity = Math.max(1, Number.parseInt(String(body.quantity ?? 1), 10) || 1);
  let resolvedAmount = Number(body.totalAmount ?? body.amount);
  let description = body.description ? body.description.trim().slice(0, 255) : null;

  if (Array.isArray(body.items) && body.items.length > 0) {
    // Merge quantities by productId preserving insertion order
    const qtyByProductId = new Map<number, number>();
    for (const rawItem of body.items) {
      const pid = Number(rawItem.productId);
      const qty = Math.max(1, Number.parseInt(String(rawItem.quantity ?? 1), 10) || 1);
      qtyByProductId.set(pid, (qtyByProductId.get(pid) ?? 0) + qty);
    }

    const uniqueIds = Array.from(qtyByProductId.keys());
    const foundProducts = await Product.findAll({
      where: { id: { [Op.in]: uniqueIds } },
    });
    const productById = new Map<number, Product>(
      foundProducts.map((p) => [Number(p.id), p])
    );

    let sumAmount = 0;
    let sumQuantity = 0;
    const descParts: string[] = [];

    for (const [pid, qty] of qtyByProductId.entries()) {
      const product = productById.get(pid);
      if (!product) {
        throw new AppError(`Sản phẩm #${pid} không tồn tại.`, 404, 'PRODUCT_NOT_FOUND');
      }
      sumAmount += Number(product.price) * qty;
      sumQuantity += qty;
      descParts.push(qty > 1 ? `${product.name} x${qty}` : product.name);
    }

    resolvedProductId = uniqueIds.length === 1 ? uniqueIds[0] : null;
    resolvedQuantity = sumQuantity;
    resolvedAmount = sumAmount;
    description = descParts.join(', ').slice(0, 255);
  } else if (body.productId !== undefined && body.productId !== null && String(body.productId).trim() !== '') {
    const pid = Number(body.productId);
    const product = await Product.findByPk(pid);
    if (!product) {
      throw new AppError('Sản phẩm được chọn không tồn tại.', 404, 'PRODUCT_NOT_FOUND');
    }
    resolvedProductId = Number(product.id);
    resolvedAmount = Number(product.price) * resolvedQuantity;
    description =
      resolvedQuantity > 1
        ? `${product.name} x${resolvedQuantity}`.slice(0, 255)
        : product.name.slice(0, 255);
  }

  if (!Number.isInteger(resolvedAmount) || resolvedAmount < 1) {
    throw new AppError('amount (or totalAmount) must be a positive integer', 400, 'INVALID_REQUEST');
  }

  const studentId =
    req.user?.role === 'STUDENT'
      ? (req.user.studentId ?? null)
      : (body.studentId?.trim() || null);
  const orderCode = `ORD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

  const vietqrFields =
    requestedMethod === 'VIETQR_SEPAY' ? buildOrderVietqrFields(resolvedAmount) : null;

  const order = await Order.create({
    orderCode,
    staffId: req.user!.userId,
    studentId,
    totalAmount: resolvedAmount,
    description,
    status: 'PENDING',
    paymentMethod: requestedMethod,
    productId: resolvedProductId,
    quantity: resolvedQuantity,
    vietqrRef: vietqrFields?.vietqrRef ?? null,
    vietqrTransferContent: vietqrFields?.vietqrTransferContent ?? null,
    vietqrUrl: vietqrFields?.vietqrUrl ?? null,
  });

  const nameMap = await buildStudentNameMap([order.studentId]);
  res.status(201).json({
    success: true,
    data: serializeOrder(order, nameMap),
  });
}

export async function updateOrderPaymentMethod(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid order id', 400, 'INVALID_REQUEST');
  }

  const { paymentMethod } = (req.body ?? {}) as { paymentMethod?: OrderPaymentMethod };
  if (
    paymentMethod !== 'SMART_CARD_WALLET' &&
    paymentMethod !== 'VIETQR_SEPAY' &&
    paymentMethod !== 'CASH'
  ) {
    throw new AppError('Phương thức thanh toán không hợp lệ.', 400, 'INVALID_REQUEST');
  }

  const methodSettings = await getPaymentMethodSettingsData();
  if (paymentMethod === 'SMART_CARD_WALLET' && !methodSettings.smartCardWallet) {
    throw new AppError(
      'Phương thức thanh toán qua Ví thẻ sinh viên đang bị tắt trong Cấu hình.',
      400,
      'PAYMENT_METHOD_DISABLED'
    );
  }
  if (paymentMethod === 'VIETQR_SEPAY' && !methodSettings.vietqrSepay) {
    throw new AppError(
      'Phương thức thanh toán trực tiếp VietQR (SePay) đang bị tắt trong Cấu hình.',
      400,
      'PAYMENT_METHOD_DISABLED'
    );
  }
  if (paymentMethod === 'CASH' && !methodSettings.cash) {
    throw new AppError(
      'Phương thức thanh toán tiền mặt đang bị tắt trong Cấu hình.',
      400,
      'PAYMENT_METHOD_DISABLED'
    );
  }

  const order = await Order.findByPk(id);
  if (!order) {
    throw new AppError(`Order not found: ${id}`, 404, 'ORDER_NOT_FOUND');
  }
  if (order.status !== 'PENDING') {
    throw new AppError(
      'Chỉ có thể đổi phương thức thanh toán khi đơn hàng đang chờ thanh toán.',
      409,
      'ORDER_NOT_PENDING'
    );
  }

  if (paymentMethod === 'VIETQR_SEPAY') {
    const vietqrFields =
      order.vietqrRef && order.vietqrUrl
        ? {
            vietqrRef: order.vietqrRef,
            vietqrTransferContent: order.vietqrTransferContent,
            vietqrUrl: order.vietqrUrl,
          }
        : buildOrderVietqrFields(Number(order.totalAmount));

    await order.update({
      paymentMethod: 'VIETQR_SEPAY',
      vietqrRef: vietqrFields.vietqrRef,
      vietqrTransferContent: vietqrFields.vietqrTransferContent,
      vietqrUrl: vietqrFields.vietqrUrl,
    });
  } else {
    await order.update({
      paymentMethod,
    });
  }

  const nameMap = await buildStudentNameMap([order.studentId]);
  res.status(200).json({
    success: true,
    data: serializeOrder(order, nameMap),
  });
}

export async function confirmCashOrder(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid order id', 400, 'INVALID_REQUEST');
  }

  const order = await Order.findByPk(id);
  if (!order) {
    throw new AppError(`Order not found: ${id}`, 404, 'ORDER_NOT_FOUND');
  }
  if (order.status !== 'PENDING') {
    throw new AppError(
      'Đơn hàng này không ở trạng thái chờ thanh toán.',
      409,
      'ORDER_NOT_PENDING'
    );
  }
  if (order.paymentMethod !== 'CASH') {
    throw new AppError(
      'Chỉ đơn hàng thanh toán bằng tiền mặt mới có thể xác nhận thủ công.',
      400,
      'INVALID_PAYMENT_METHOD'
    );
  }

  await order.update({
    status: 'PAID',
    paidAt: new Date(),
  });

  await AuditLog.create({
    actorUserId: req.user?.userId ?? null,
    actorUsername: req.user?.username ?? 'staff',
    actorRole: req.user?.role ?? null,
    action: 'ORDER_CASH_PAID',
    severity: 'INFO',
    studentId: order.studentId,
    cardId: null,
    result: 'SUCCESS',
    correlationId: null,
    ipAddr: req.ip ?? null,
    description: `Xác nhận thu tiền mặt đơn hàng ${order.orderCode} (${order.totalAmount} VND)`,
    metadata: {
      orderId: Number(order.id),
      orderCode: order.orderCode,
      amount: Number(order.totalAmount),
    },
  }).catch(() => {});

  const nameMap = await buildStudentNameMap([order.studentId]);
  res.status(200).json({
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
