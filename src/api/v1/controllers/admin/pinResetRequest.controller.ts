import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { Card, InformationStudent, PinResetRequest, User } from '../../models';
import { recordAuditEvent } from '../../services/audit.service';
import { adminResetCardPin } from '../../services/card.service';
import {
  sendPinResetApprovedEmail,
  sendPinResetRejectedEmail,
} from '../../services/mail.service';

/**
 * POST /api/v1/cards/pin-reset-requests (STUDENT)
 * Verifies the student's login password first, prevents duplicate PENDING requests per card,
 * and creates a PENDING request for Admin verification.
 */
export async function handleCreatePinResetRequest(req: Request, res: Response): Promise<void> {
  const userId = req.user?.userId;
  const studentId = req.user?.studentId;
  if (!userId || !studentId) {
    throw new AppError('Chỉ tài khoản sinh viên mới có thể gửi yêu cầu cấp lại PIN.', 403, 'FORBIDDEN');
  }

  const { password, reason } = (req.body ?? {}) as {
    password?: unknown;
    reason?: unknown;
  };

  if (typeof password !== 'string' || !password.trim()) {
    throw new AppError('Vui lòng nhập mật khẩu đăng nhập hiện tại để xác minh.', 400, 'INVALID_REQUEST');
  }

  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3 || trimmedReason.length > 255) {
    throw new AppError('Vui lòng nhập lý do quên mã PIN (từ 3 đến 255 ký tự).', 400, 'INVALID_REQUEST');
  }

  const user = await User.findByPk(userId);
  if (!user || !user.isActive) {
    throw new AppError('Tài khoản không hợp lệ hoặc đang bị khóa.', 401, 'UNAUTHORIZED');
  }

  const passwordValid = await bcrypt.compare(password, user.passwordHash);
  if (!passwordValid) {
    throw new AppError('Mật khẩu đăng nhập không chính xác.', 400, 'WRONG_CURRENT_PASSWORD');
  }

  // Find the student's current card (ACTIVE, BLOCKED, or SUSPENDED — not PENDING/REVOKED)
  const card = await Card.findOne({
    where: {
      studentId,
      cardStatus: { [Op.in]: ['ACTIVE', 'BLOCKED', 'SUSPENDED'] },
    },
    order: [['createdAt', 'DESC']],
  });

  if (!card) {
    throw new AppError(
      'Không tìm thấy thẻ sinh viên hợp lệ để gửi yêu cầu cấp lại mã PIN.',
      404,
      'CARD_NOT_FOUND'
    );
  }

  const existingPending = await PinResetRequest.findOne({
    where: {
      cardId: card.cardId,
      status: 'PENDING',
    },
  });

  if (existingPending) {
    throw new AppError(
      'Bạn đã có một yêu cầu cấp lại mã PIN đang chờ quản trị viên duyệt.',
      409,
      'PIN_RESET_REQUEST_ALREADY_PENDING'
    );
  }

  const created = await PinResetRequest.create({
    studentId,
    cardId: card.cardId,
    cardNumber: card.cardNumber || card.cardId.slice(0, 12),
    reason: trimmedReason,
    status: 'PENDING',
  });

  void recordAuditEvent({
    action: 'STUDENT_PIN_RESET_REQUESTED',
    severity: 'MEDIUM',
    result: 'SUCCESS',
    actorUserId: userId,
    actorUsername: user.username,
    actorRole: user.role,
    studentId,
    cardId: card.cardId,
    ipAddr: req.ip ?? null,
    description: `Sinh viên ${studentId} gửi yêu cầu cấp lại mã PIN thẻ ${card.cardNumber}: "${trimmedReason}".`,
    metadata: { requestId: Number(created.id), reason: trimmedReason },
  });

  res.status(201).json({
    success: true,
    data: {
      id: Number(created.id),
      studentId: created.studentId,
      cardId: created.cardId,
      cardNumber: created.cardNumber,
      reason: created.reason,
      status: created.status,
      createdAt: created.createdAt,
    },
  });
}

/**
 * GET /api/v1/cards/pin-reset-requests/me (STUDENT)
 */
export async function handleListMyPinResetRequests(req: Request, res: Response): Promise<void> {
  const studentId = req.user?.studentId;
  if (!studentId) {
    throw new AppError('Chỉ tài khoản sinh viên mới có thể xem yêu cầu của mình.', 403, 'FORBIDDEN');
  }

  const rows = await PinResetRequest.findAll({
    where: { studentId },
    order: [['createdAt', 'DESC']],
    limit: 20,
  });

  res.status(200).json({
    success: true,
    data: rows.map((r) => ({
      id: Number(r.id),
      studentId: r.studentId,
      cardId: r.cardId,
      cardNumber: r.cardNumber,
      reason: r.reason,
      status: r.status,
      adminNote: r.adminNote,
      processedAt: r.processedAt,
      createdAt: r.createdAt,
    })),
  });
}

/**
 * GET /api/v1/admin/pin-reset-requests (ADMIN)
 */
export async function handleListAdminPinResetRequests(req: Request, res: Response): Promise<void> {
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
  const where: Record<string, unknown> = {};
  if (statusFilter === 'PENDING' || statusFilter === 'APPROVED' || statusFilter === 'REJECTED') {
    where.status = statusFilter;
  }

  const [rows, pendingCount, infos] = await Promise.all([
    PinResetRequest.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: 200,
    }),
    PinResetRequest.count({ where: { status: 'PENDING' } }),
    InformationStudent.findAll({
      attributes: ['studentId', 'fullName', 'email', 'faculty', 'className'],
    }),
  ]);

  const infoMap = new Map(infos.map((i) => [i.studentId, i]));

  res.status(200).json({
    success: true,
    data: {
      pendingCount,
      items: rows.map((r) => {
        const info = infoMap.get(r.studentId);
        return {
          id: Number(r.id),
          studentId: r.studentId,
          studentName: info?.fullName || r.studentId,
          studentEmail: info?.email || '',
          studentClass: info?.className || '',
          cardId: r.cardId,
          cardNumber: r.cardNumber,
          reason: r.reason,
          status: r.status,
          adminNote: r.adminNote,
          processedBy: r.processedBy !== null ? Number(r.processedBy) : null,
          processedAt: r.processedAt,
          createdAt: r.createdAt,
        };
      }),
    },
  });
}

/**
 * POST /api/v1/admin/pin-reset-requests/:id/approve (ADMIN)
 * Resets card PIN on chip, re-wraps MK via mk_admin_wrapped, sets mustChangePin=true,
 * marks request APPROVED, and emails the student.
 */
export async function handleApprovePinResetRequest(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid request id', 400, 'INVALID_REQUEST');
  }

  const requestRow = await PinResetRequest.findByPk(id);
  if (!requestRow) {
    throw new AppError('Không tìm thấy yêu cầu cấp lại mã PIN.', 404, 'REQUEST_NOT_FOUND');
  }
  if (requestRow.status !== 'PENDING') {
    throw new AppError('Yêu cầu này đã được xử lý trước đó.', 409, 'REQUEST_ALREADY_PROCESSED');
  }

  const { newPin, adminNote } = (req.body ?? {}) as {
    newPin?: unknown;
    adminNote?: unknown;
  };

  const targetPin = typeof newPin === 'string' && newPin.trim() ? newPin.trim() : '123456';
  if (!/^\d{6}$/.test(targetPin)) {
    throw new AppError('Mã PIN tạm thời phải gồm đúng 6 chữ số.', 400, 'INVALID_PIN_FORMAT');
  }

  const noteStr = typeof adminNote === 'string' ? adminNote.trim().slice(0, 255) : '';

  // Execute chip RESET_PIN + re-wrap mk_pin_wrapped + unblock card + mustChangePin=true
  await adminResetCardPin({
    cardId: requestRow.cardId,
    newPin: targetPin,
    reason: noteStr || `Duyệt yêu cầu quên mã PIN #${requestRow.id}: ${requestRow.reason}`,
    actorUserId: req.user?.userId ?? null,
    actorUsername: req.user?.username ?? null,
    actorRole: req.user?.role ?? null,
    ipAddr: req.ip ?? null,
  });

  await requestRow.update({
    status: 'APPROVED',
    adminNote: noteStr || `Đã cấp lại mã PIN tạm thời (${targetPin})`,
    processedBy: req.user?.userId ?? null,
    processedAt: new Date(),
  });

  // Send approval notification email to student's registered email
  const info = await InformationStudent.findByPk(requestRow.studentId);
  const emailResult = await sendPinResetApprovedEmail({
    to: info?.email ?? '',
    fullName: info?.fullName || requestRow.studentId,
    studentId: requestRow.studentId,
    cardNumber: requestRow.cardNumber,
    tempPin: targetPin,
    adminNote: noteStr || null,
  });

  res.status(200).json({
    success: true,
    data: {
      id: Number(requestRow.id),
      status: requestRow.status,
      adminNote: requestRow.adminNote,
      processedAt: requestRow.processedAt,
      tempPin: targetPin,
      emailSent: emailResult.sent,
      emailReason: emailResult.reason ?? null,
      studentEmail: info?.email ?? '',
    },
  });
}

/**
 * POST /api/v1/admin/pin-reset-requests/:id/reject (ADMIN)
 * Marks request REJECTED with a clear reason and emails the student.
 */
export async function handleRejectPinResetRequest(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid request id', 400, 'INVALID_REQUEST');
  }

  const requestRow = await PinResetRequest.findByPk(id);
  if (!requestRow) {
    throw new AppError('Không tìm thấy yêu cầu cấp lại mã PIN.', 404, 'REQUEST_NOT_FOUND');
  }
  if (requestRow.status !== 'PENDING') {
    throw new AppError('Yêu cầu này đã được xử lý trước đó.', 409, 'REQUEST_ALREADY_PROCESSED');
  }

  const { adminNote, reason } = (req.body ?? {}) as {
    adminNote?: unknown;
    reason?: unknown;
  };
  const rejectReason = String(adminNote ?? reason ?? '').trim();
  if (rejectReason.length < 3 || rejectReason.length > 255) {
    throw new AppError('Vui lòng nhập rõ lý do từ chối (từ 3 đến 255 ký tự).', 400, 'INVALID_REQUEST');
  }

  await requestRow.update({
    status: 'REJECTED',
    adminNote: rejectReason,
    processedBy: req.user?.userId ?? null,
    processedAt: new Date(),
  });

  const info = await InformationStudent.findByPk(requestRow.studentId);
  const emailResult = await sendPinResetRejectedEmail({
    to: info?.email ?? '',
    fullName: info?.fullName || requestRow.studentId,
    studentId: requestRow.studentId,
    cardNumber: requestRow.cardNumber,
    rejectReason,
  });

  res.status(200).json({
    success: true,
    data: {
      id: Number(requestRow.id),
      status: requestRow.status,
      adminNote: requestRow.adminNote,
      processedAt: requestRow.processedAt,
      emailSent: emailResult.sent,
      emailReason: emailResult.reason ?? null,
      studentEmail: info?.email ?? '',
    },
  });
}
