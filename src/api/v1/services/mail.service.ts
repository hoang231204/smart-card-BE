import nodemailer from 'nodemailer';
import { env } from '../../../config/env';

export interface EmailSendResult {
  sent: boolean;
  reason?: string;
}

const MAIL_WEBHOOK_TIMEOUT_MS = 10_000;
const SMTP_CONNECTION_TIMEOUT_MS = 6_000;
const SMTP_SOCKET_TIMEOUT_MS = 8_000;

function isWebhookConfigured(): boolean {
  return Boolean(env.smtp.webhookUrl);
}

function isSmtpConfigured(): boolean {
  return Boolean((env.smtp.service || env.smtp.host) && env.smtp.user && env.smtp.pass);
}

function createTransporter() {
  const timeouts = {
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
  };

  if (env.smtp.service) {
    return nodemailer.createTransport({
      service: env.smtp.service,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.pass,
      },
      ...timeouts,
    });
  }

  return nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure || env.smtp.port === 465,
    auth: {
      user: env.smtp.user,
      pass: env.smtp.pass,
    },
    ...timeouts,
  });
}

async function sendViaWebhook(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<EmailSendResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MAIL_WEBHOOK_TIMEOUT_MS);

  try {
    const res = await fetch(env.smtp.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
      body: JSON.stringify({
        secret: env.smtp.webhookSecret || undefined,
        to: params.to,
        subject: params.subject,
        html: params.html,
      }),
    });

    const text = await res.text();
    let parsed: { ok?: boolean; error?: string } | null = null;
    try {
      parsed = JSON.parse(text) as { ok?: boolean; error?: string };
    } catch {
      parsed = null;
    }

    if (!res.ok || (parsed && parsed.ok === false)) {
      console.error('[MAIL] Webhook failed:', res.status, text.slice(0, 300));
      return { sent: false, reason: 'MAIL_WEBHOOK_FAILED' };
    }

    return { sent: true };
  } catch (err) {
    console.error('[MAIL] Failed to call mail webhook:', err);
    return { sent: false, reason: 'MAIL_WEBHOOK_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

async function sendHtmlEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<EmailSendResult> {
  const recipient = params.to.trim();
  if (!recipient || !recipient.includes('@')) {
    return { sent: false, reason: 'STUDENT_EMAIL_MISSING' };
  }

  // 1. Prefer HTTPS Mail Webhook (Google Apps Script) — works on Render Free Tier (port 443)
  if (isWebhookConfigured()) {
    return sendViaWebhook({
      to: recipient,
      subject: params.subject,
      html: params.html,
    });
  }

  // 2. Fallback to direct SMTP (Nodemailer) — works on local machine / non-SMTP-blocked hosts
  if (!isSmtpConfigured()) {
    console.warn('[MAIL] Chưa cấu hình MAIL_WEBHOOK_URL hoặc SMTP, bỏ qua gửi email.');
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const transporter = createTransporter();
    const fromHeader = env.smtp.from || env.smtp.user;

    await transporter.sendMail({
      from: `"Smart Student Card" <${fromHeader}>`,
      to: recipient,
      subject: params.subject,
      html: params.html,
    });

    return { sent: true };
  } catch (err) {
    console.error('[MAIL] Failed to send SMTP email:', err);
    return { sent: false, reason: 'SMTP_SEND_FAILED' };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendPinResetApprovedEmail(params: {
  to: string;
  fullName: string;
  studentId: string;
  cardNumber: string;
  tempPin: string;
  adminNote?: string | null;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(params.fullName || params.studentId);
  const safeNote = params.adminNote?.trim() ? escapeHtml(params.adminNote.trim()) : '';

  return sendHtmlEmail({
    to: params.to,
    subject: `[Smart Student Card] Yêu cầu cấp lại mã PIN thẻ ${params.cardNumber} đã được duyệt`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1e293b; line-height: 1.6;">
        <div style="background: #2563eb; color: #ffffff; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <h2 style="margin: 0; font-size: 18px;">Smart Student Card — Thông báo cấp lại mã PIN</h2>
        </div>
        <div style="border: 1px solid #e2e8f0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p>Xin chào <strong>${safeName}</strong> (Mã SV: <strong>${escapeHtml(params.studentId)}</strong>),</p>
          <p>Yêu cầu cấp lại mã PIN cho thẻ sinh viên <strong>${escapeHtml(params.cardNumber)}</strong> của bạn đã được quản trị viên <strong>chấp nhận</strong>.</p>
          <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px; padding: 14px 18px; margin: 16px 0; text-align: center;">
            <div style="font-size: 13px; color: #475569;">Mã PIN tạm thời mới của bạn là:</div>
            <div style="font-size: 26px; font-weight: 800; letter-spacing: 6px; color: #1d4ed8; margin-top: 6px;">${escapeHtml(params.tempPin)}</div>
          </div>
          ${safeNote ? `<p><strong>Ghi chú từ quản trị viên:</strong> ${safeNote}</p>` : ''}
          <p style="color: #b45309; background: #fffbeb; padding: 10px 14px; border-radius: 8px; font-size: 13.5px;">
            <strong>Lưu ý bảo mật:</strong> Khi mở ứng dụng Smart Student Card lần tiếp theo, hệ thống sẽ yêu cầu bạn <strong>đổi mã PIN tạm thời này sang mã PIN cá nhân mới</strong> để bảo vệ tài khoản và thẻ của bạn.
          </p>
          <p style="font-size: 12.5px; color: #64748b; margin-top: 20px;">Trân trọng,<br/>Hệ thống Thẻ Sinh viên Thông minh</p>
        </div>
      </div>
    `,
  });
}

export async function sendPinResetRejectedEmail(params: {
  to: string;
  fullName: string;
  studentId: string;
  cardNumber: string;
  rejectReason: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(params.fullName || params.studentId);
  const safeReason = escapeHtml(params.rejectReason.trim());

  return sendHtmlEmail({
    to: params.to,
    subject: `[Smart Student Card] Yêu cầu cấp lại mã PIN thẻ ${params.cardNumber} bị từ chối`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1e293b; line-height: 1.6;">
        <div style="background: #dc2626; color: #ffffff; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <h2 style="margin: 0; font-size: 18px;">Smart Student Card — Thông báo từ chối yêu cầu PIN</h2>
        </div>
        <div style="border: 1px solid #e2e8f0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p>Xin chào <strong>${safeName}</strong> (Mã SV: <strong>${escapeHtml(params.studentId)}</strong>),</p>
          <p>Yêu cầu cấp lại mã PIN cho thẻ sinh viên <strong>${escapeHtml(params.cardNumber)}</strong> của bạn <strong>chưa được chấp nhận</strong>.</p>
          <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 14px 16px; margin: 16px 0;">
            <div style="font-size: 13px; color: #991b1b; font-weight: 700;">Lý do từ chối:</div>
            <div style="margin-top: 4px; color: #7f1d1d;">${safeReason}</div>
          </div>
          <p>Nếu bạn cần hỗ trợ thêm, vui lòng mang theo thẻ sinh viên / CCCD đến trực tiếp phòng quản trị để được xác minh và cấp lại mã PIN.</p>
          <p style="font-size: 12.5px; color: #64748b; margin-top: 20px;">Trân trọng,<br/>Hệ thống Thẻ Sinh viên Thông minh</p>
        </div>
      </div>
    `,
  });
}
