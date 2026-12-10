import { AuditLog, AuditResult, AuditSeverity } from '../models/AuditLog';

const FORBIDDEN_KEYS = new Set([
  'pin',
  'oldpin',
  'newpin',
  'initialpin',
  'password',
  'passwordhash',
  'privatekey',
  'token',
  'accesstoken',
  'secret',
  'hashsecret',
  'vnp_hashsecret',
]);

/**
 * Strips any sensitive fields (PIN, passwords, private keys, tokens) before writing audit metadata (BR-18).
 */
function sanitizeMetadata(
  raw?: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!raw) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) {
      continue;
    }
    clean[k] = v;
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

/**
 * UC14: Non-blocking audit logger. Never throws into business flows.
 */
export async function recordAuditEvent(params: {
  action: string;
  severity?: AuditSeverity;
  result?: AuditResult;
  actorUserId?: number | null;
  actorUsername?: string | null;
  actorRole?: string | null;
  studentId?: string | null;
  cardId?: string | null;
  correlationId?: string | null;
  ipAddr?: string | null;
  description: string;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    await AuditLog.create({
      action: params.action.slice(0, 64),
      severity: params.severity ?? 'INFO',
      result: params.result ?? 'SUCCESS',
      actorUserId: params.actorUserId ?? null,
      actorUsername: params.actorUsername ?? null,
      actorRole: params.actorRole ?? null,
      studentId: params.studentId ?? null,
      cardId: params.cardId ?? null,
      correlationId: params.correlationId ?? null,
      ipAddr: params.ipAddr ?? null,
      description: params.description.slice(0, 500),
      metadata: sanitizeMetadata(params.metadata),
    });
  } catch (err) {
    console.warn('[AuditLog] failed to persist event:', err instanceof Error ? err.message : err);
  }
}
