import { NextFunction, Request, Response } from 'express';
import { AuditSeverity } from '../../models/AuditLog';
import { recordAuditEvent } from '../../services/audit.service';
import { invalidatePermissionCache } from './requirePermission.middleware';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function resolveAdminAuditAction(method: string, path: string): { action: string; label: string } {
  const m = method.toUpperCase();
  const p = path.split('?')[0].replace(/\/+$/, '');

  if (p === '/auth/login' || p === '/login') return { action: 'ADMIN_LOGIN', label: 'Đăng nhập' };
  if (p.startsWith('/teachers')) {
    if (m === 'POST') return { action: 'ADMIN_TEACHER_CREATE', label: 'Thêm giảng viên' };
    if (p.endsWith('/status')) return { action: 'ADMIN_TEACHER_STATUS', label: 'Khóa/mở khóa giảng viên' };
    if (m === 'PUT' || m === 'PATCH') return { action: 'ADMIN_TEACHER_UPDATE', label: 'Cập nhật giảng viên' };
    if (m === 'DELETE') return { action: 'ADMIN_TEACHER_DELETE', label: 'Xóa giảng viên' };
  }
  if (p.startsWith('/rooms')) {
    if (m === 'POST') return { action: 'ADMIN_ROOM_CREATE', label: 'Tạo phòng học' };
    if (p.endsWith('/status')) return { action: 'ADMIN_ROOM_STATUS', label: 'Khóa/mở khóa phòng học' };
    if (m === 'PUT' || m === 'PATCH') return { action: 'ADMIN_ROOM_UPDATE', label: 'Cập nhật phòng học' };
    if (m === 'DELETE') return { action: 'ADMIN_ROOM_DELETE', label: 'Xóa phòng học' };
  }
  if (p.startsWith('/faculties')) {
    if (p.includes('/classes')) {
      if (m === 'POST') return { action: 'ADMIN_CLASS_CREATE', label: 'Thêm lớp hành chính' };
      if (m === 'DELETE') return { action: 'ADMIN_CLASS_DELETE', label: 'Xóa lớp hành chính' };
      return { action: 'ADMIN_CLASS_UPDATE', label: 'Cập nhật lớp hành chính' };
    }
    if (p.includes('/majors')) {
      if (m === 'POST') return { action: 'ADMIN_MAJOR_CREATE', label: 'Thêm ngành học' };
      if (m === 'DELETE') return { action: 'ADMIN_MAJOR_DELETE', label: 'Xóa ngành học' };
      return { action: 'ADMIN_MAJOR_UPDATE', label: 'Cập nhật ngành học' };
    }
    if (p.endsWith('/status')) return { action: 'ADMIN_FACULTY_STATUS', label: 'Khóa/mở khóa khoa' };
    if (m === 'POST') return { action: 'ADMIN_FACULTY_CREATE', label: 'Thêm khoa' };
    if (m === 'DELETE') return { action: 'ADMIN_FACULTY_DELETE', label: 'Xóa khoa' };
    return { action: 'ADMIN_FACULTY_UPDATE', label: 'Cập nhật khoa' };
  }
  if (p.startsWith('/students')) {
    if (m === 'POST') return { action: 'ADMIN_STUDENT_CREATE', label: 'Tạo sinh viên' };
    if (p.endsWith('/password')) return { action: 'ADMIN_STUDENT_PASSWORD_RESET', label: 'Đổi mật khẩu sinh viên' };
    if (p.endsWith('/status')) return { action: 'ADMIN_STUDENT_STATUS', label: 'Đổi trạng thái sinh viên' };
    if (m === 'PUT' || m === 'PATCH') return { action: 'ADMIN_STUDENT_UPDATE', label: 'Cập nhật sinh viên' };
    if (m === 'DELETE') return { action: 'ADMIN_STUDENT_DELETE', label: 'Xóa sinh viên' };
  }
  if (p.startsWith('/pin-reset-requests')) {
    if (p.endsWith('/approve')) return { action: 'ADMIN_PIN_RESET_APPROVE', label: 'Duyệt cấp lại mã PIN' };
    if (p.endsWith('/reject')) return { action: 'ADMIN_PIN_RESET_REJECT', label: 'Từ chối yêu cầu cấp lại PIN' };
  }
  if (p.startsWith('/cards')) {
    if (p.endsWith('/issue')) return { action: 'ADMIN_CARD_ISSUE', label: 'Phát hành thẻ' };
    if (p.endsWith('/retry-provision')) return { action: 'ADMIN_CARD_RETRY_PROVISION', label: 'Thử lại phát hành thẻ' };
    if (p.endsWith('/reissue')) return { action: 'ADMIN_CARD_REISSUE', label: 'Cấp lại thẻ' };
    if (p.endsWith('/status')) return { action: 'ADMIN_CARD_STATUS', label: 'Đổi trạng thái thẻ' };
    if (p.endsWith('/scan')) return { action: 'ADMIN_CARD_SCAN', label: 'Quét thẻ' };
    if (p.endsWith('/reset')) return { action: 'ADMIN_CARD_RESET', label: 'Reset phiên thẻ' };
    if (p.endsWith('/session')) return { action: 'ADMIN_CARD_SESSION_CLOSE', label: 'Hủy session thẻ' };
    if (p.endsWith('/verify-pin')) return { action: 'ADMIN_CARD_VERIFY_PIN', label: 'Xác thực PIN thẻ' };
    if (p.endsWith('/change-pin')) return { action: 'ADMIN_CARD_CHANGE_PIN', label: 'Đổi PIN thẻ' };
    if (p.endsWith('/reset-pin')) return { action: 'ADMIN_CARD_RESET_PIN', label: 'Đặt lại PIN thẻ' };
    if (p.endsWith('/profile')) return { action: 'ADMIN_CARD_PROFILE_UPDATE', label: 'Cập nhật hồ sơ trên thẻ' };
    if (p.endsWith('/photo')) {
      return m === 'DELETE'
        ? { action: 'ADMIN_CARD_PHOTO_DELETE', label: 'Xóa ảnh trên thẻ' }
        : { action: 'ADMIN_CARD_PHOTO_UPDATE', label: 'Cập nhật ảnh trên thẻ' };
    }
    if (m === 'DELETE') return { action: 'ADMIN_CARD_DELETE', label: 'Xóa thẻ' };
  }
  if (p.startsWith('/wallets')) {
    if (p.endsWith('/top-up')) return { action: 'ADMIN_WALLET_TOP_UP', label: 'Nạp tiền vào ví' };
    if (p.endsWith('/status')) return { action: 'ADMIN_WALLET_STATUS', label: 'Đổi trạng thái ví' };
    if (m === 'DELETE') return { action: 'ADMIN_WALLET_DELETE', label: 'Xóa ví' };
  }
  if (p.startsWith('/attendance')) {
    if (p.endsWith('/tap')) return { action: 'TEACHER_ATTENDANCE_TAP', label: 'Điểm danh quẹt thẻ' };
    if (p.endsWith('/excuse')) return { action: 'TEACHER_ATTENDANCE_EXCUSE', label: 'Cập nhật nghỉ phép' };
    if (p.includes('/sessions/') && p.endsWith('/status')) {
      return { action: 'TEACHER_SESSION_STATUS', label: 'Khóa/mở khóa ca học' };
    }
    if (p.includes('/sessions/') && (m === 'PUT' || m === 'PATCH')) {
      return { action: 'TEACHER_SESSION_UPDATE', label: 'Cập nhật ca học' };
    }
    if (p.endsWith('/sessions')) return { action: 'TEACHER_SESSION_CREATE', label: 'Tạo ca học' };
    if (p.includes('/sessions/') && m === 'DELETE') {
      return { action: 'TEACHER_SESSION_DELETE', label: 'Xóa ca học' };
    }
    if (p.endsWith('/students/import')) {
      return { action: 'TEACHER_CLASS_IMPORT', label: 'Import danh sách sinh viên lớp học' };
    }
    if (p.includes('/classrooms/') && p.endsWith('/status')) {
      return { action: 'TEACHER_CLASS_STATUS', label: 'Khóa/mở khóa lớp học' };
    }
    if (p.includes('/classrooms/') && (m === 'PUT' || m === 'PATCH')) {
      return { action: 'TEACHER_CLASS_UPDATE', label: 'Cập nhật lớp học' };
    }
    if (m === 'POST') return { action: 'TEACHER_CLASS_CREATE', label: 'Tạo lớp học' };
    if (m === 'DELETE') return { action: 'TEACHER_CLASS_DELETE', label: 'Xóa lớp học' };
  }
  if (p.startsWith('/product-categories')) {
    if (m === 'POST') return { action: 'ADMIN_PRODUCT_CATEGORY_CREATE', label: 'Thêm danh mục sản phẩm' };
    if (m === 'PUT' || m === 'PATCH') return { action: 'ADMIN_PRODUCT_CATEGORY_UPDATE', label: 'Cập nhật danh mục sản phẩm' };
    if (m === 'DELETE') return { action: 'ADMIN_PRODUCT_CATEGORY_DELETE', label: 'Xóa danh mục sản phẩm' };
  }
  if (p.startsWith('/products')) {
    if (m === 'POST') return { action: 'ADMIN_PRODUCT_CREATE', label: 'Thêm sản phẩm' };
    if (m === 'PUT' || m === 'PATCH') return { action: 'ADMIN_PRODUCT_UPDATE', label: 'Cập nhật sản phẩm' };
    if (m === 'DELETE') return { action: 'ADMIN_PRODUCT_DELETE', label: 'Xóa sản phẩm' };
  }
  if (p.startsWith('/settings')) {
    return { action: 'ADMIN_SETTINGS_UPDATE', label: 'Cập nhật cấu hình hệ thống' };
  }
  if (p.startsWith('/orders')) {
    if (p.endsWith('/confirm-cash')) return { action: 'ADMIN_ORDER_CONFIRM_CASH', label: 'Xác nhận thu tiền mặt' };
    if (p.endsWith('/payment-method')) return { action: 'ADMIN_ORDER_PAYMENT_METHOD', label: 'Đổi phương thức thanh toán' };
    if (m === 'POST') return { action: 'ADMIN_ORDER_CREATE', label: 'Tạo đơn hàng' };
  }
  if (p.startsWith('/payments')) {
    if (p.endsWith('/initiate')) return { action: 'ADMIN_PAYMENT_INITIATE', label: 'Khởi tạo thanh toán' };
    if (p.endsWith('/confirm')) return { action: 'ADMIN_PAYMENT_CONFIRM', label: 'Xác nhận thanh toán' };
  }
  if (p.startsWith('/users')) {
    if (m === 'POST') return { action: 'ADMIN_USER_CREATE', label: 'Tạo tài khoản quản trị' };
    if (p.endsWith('/status')) return { action: 'ADMIN_USER_STATUS', label: 'Khóa/mở tài khoản quản trị' };
    if (m === 'PUT' || m === 'PATCH') return { action: 'ADMIN_USER_UPDATE', label: 'Cập nhật tài khoản quản trị' };
    if (m === 'DELETE') return { action: 'ADMIN_USER_DELETE', label: 'Xóa tài khoản quản trị' };
  }
  if (p.startsWith('/roles')) {
    if (p.endsWith('/permissions')) return { action: 'ADMIN_ROLE_PERMISSIONS', label: 'Cập nhật phân quyền' };
    if (p.includes('/create') || m === 'POST') return { action: 'ADMIN_ROLE_CREATE', label: 'Tạo nhóm quyền' };
    if (p.includes('/edit') || m === 'PATCH' || m === 'PUT') return { action: 'ADMIN_ROLE_UPDATE', label: 'Cập nhật nhóm quyền' };
    if (p.includes('/delete') || m === 'DELETE') return { action: 'ADMIN_ROLE_DELETE', label: 'Xóa nhóm quyền' };
  }
  if (p.startsWith('/transactions') && m === 'DELETE') {
    return { action: 'ADMIN_TRANSACTION_DELETE', label: 'Thử xóa giao dịch sổ cái' };
  }

  return { action: `ADMIN_${m}`, label: `${m} ${p}` };
}

function resolveSeverity(method: string, statusCode: number, action: string): AuditSeverity {
  if (statusCode >= 500) return 'CRITICAL';
  if (statusCode === 401 || statusCode === 403) return 'HIGH';
  if (method === 'DELETE' || action.includes('REISSUE') || action.includes('PERMISSIONS')) {
    return 'HIGH';
  }
  if (statusCode >= 400 || action.includes('STATUS') || action.includes('TOP_UP')) {
    return 'MEDIUM';
  }
  return 'INFO';
}

function extractString(obj: unknown, key: string): string | null {
  if (!obj || typeof obj !== 'object') return null;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

/**
 * Records every mutating admin portal action (both SUCCESS and FAILED) into `audit_logs`.
 */
export function adminAuditMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  let capturedBody: unknown = null;
  const adminPath = (req.originalUrl || req.path).split('?')[0].replace(/^\/api\/v1\/admin/, '') || '/';

  res.json = ((body: unknown) => {
    capturedBody = body;
    return originalJson(body);
  }) as Response['json'];

  res.on('finish', () => {
    const statusCode = res.statusCode;
    const isSuccess = statusCode >= 200 && statusCode < 400;
    if (isSuccess && (adminPath.startsWith('/roles') || adminPath.startsWith('/users'))) {
      invalidatePermissionCache();
    }
    const { action, label } = resolveAdminAuditAction(req.method, adminPath);

    const responseObj = capturedBody && typeof capturedBody === 'object'
      ? (capturedBody as Record<string, unknown>)
      : null;
    const responseData = responseObj?.data && typeof responseObj.data === 'object'
      ? (responseObj.data as Record<string, unknown>)
      : null;
    const responseError = responseObj?.error && typeof responseObj.error === 'object'
      ? (responseObj.error as Record<string, unknown>)
      : null;

    const loginUser =
      responseData?.user && typeof responseData.user === 'object'
        ? (responseData.user as Record<string, unknown>)
        : null;

    const actorUserId =
      req.user?.userId ??
      (typeof loginUser?.id === 'number' ? loginUser.id : null);
    const actorUsername =
      req.user?.username ??
      extractString(loginUser, 'username') ??
      extractString(req.body, 'username') ??
      'anonymous';
    const actorRole =
      req.user?.role ??
      extractString(loginUser, 'role') ??
      null;

    const studentId =
      extractString(req.params, 'studentId') ??
      extractString(req.body, 'studentId') ??
      extractString(responseData, 'studentId') ??
      null;
    const cardId =
      extractString(req.params, 'cardId') ??
      (req.path.startsWith('/cards/') ? extractString(req.params, 'id') : null) ??
      extractString(req.body, 'cardId') ??
      extractString(responseData, 'cardId') ??
      null;

    const errCode = extractString(responseError, 'code');
    const errMsg = extractString(responseError, 'message');

    const description = isSuccess
      ? `${actorUsername} thực hiện "${label}" thành công (${req.method} /admin${req.path}).`
      : `${actorUsername} thực hiện "${label}" thất bại (HTTP ${statusCode}${errCode ? ` · ${errCode}` : ''})${errMsg ? `: ${errMsg}` : ''}.`;

    void recordAuditEvent({
      action,
      severity: resolveSeverity(req.method.toUpperCase(), statusCode, action),
      result: isSuccess ? 'SUCCESS' : 'FAILED',
      actorUserId,
      actorUsername,
      actorRole,
      studentId,
      cardId,
      ipAddr: req.ip ?? null,
      description,
      metadata: {
        method: req.method.toUpperCase(),
        path: `/api/v1/admin${req.path}`,
        statusCode,
        ...(errCode ? { errorCode: errCode } : {}),
      },
    });
  });

  next();
}
