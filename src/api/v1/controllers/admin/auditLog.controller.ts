import { Request, Response } from 'express';
import { Op, WhereOptions } from 'sequelize';
import { AuditLog } from '../../models';

/**
 * GET /api/v1/admin/audit-logs
 * UC14: Paginated, filterable security & operational audit log endpoint.
 */
export async function handleListAuditLogs(req: Request, res: Response): Promise<void> {
  const {
    action,
    severity,
    studentId,
    cardId,
    result,
    fromDate,
    toDate,
    page = '1',
    limit = '50',
  } = req.query as Record<string, string | undefined>;

  const where: WhereOptions = {};
  if (action) where.action = action.trim();
  if (severity && ['INFO', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(severity.toUpperCase())) {
    where.severity = severity.toUpperCase();
  }
  if (studentId) where.studentId = studentId.trim();
  if (cardId) where.cardId = cardId.trim();
  if (result && ['SUCCESS', 'FAILED'].includes(result.toUpperCase())) {
    where.result = result.toUpperCase();
  }
  if (fromDate || toDate) {
    const cond: Record<symbol, Date> = {};
    if (fromDate) cond[Op.gte] = new Date(fromDate);
    if (toDate) cond[Op.lte] = new Date(toDate);
    where.createdAt = cond;
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(200, Math.max(1, Number(limit) || 50));
  const offset = (pageNum - 1) * limitNum;

  const { rows, count } = await AuditLog.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    limit: limitNum,
    offset,
  });

  res.status(200).json({
    success: true,
    data: {
      items: rows.map((row) => ({
        id: Number(row.id),
        actorUserId: row.actorUserId !== null ? Number(row.actorUserId) : null,
        actorUsername: row.actorUsername,
        actorRole: row.actorRole,
        action: row.action,
        severity: row.severity,
        studentId: row.studentId,
        cardId: row.cardId,
        result: row.result,
        correlationId: row.correlationId,
        ipAddr: row.ipAddr,
        description: row.description,
        metadata: row.metadata,
        createdAt: row.createdAt,
      })),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: count,
        totalPages: Math.max(1, Math.ceil(count / limitNum)),
      },
    },
  });
}
