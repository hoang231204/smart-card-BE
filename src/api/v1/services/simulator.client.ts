import jwt from 'jsonwebtoken';
import { env } from '../../../config/env';
import { AppError } from '../middlewares/errorHandler';

export type SimulatorScope = 'card:use' | 'card:provision' | 'card:admin' | 'system:read';

export type SimulatorErrorCode =
  | 'INVALID_REQUEST'
  | 'UNAUTHORIZED'
  | 'SESSION_NOT_FOUND'
  | 'SESSION_BUSY'
  | 'INVALID_SESSION_STATE'
  | 'APDU_TOO_LARGE'
  | 'INVALID_APDU'
  | 'SESSION_LIMIT_EXCEEDED'
  | 'SIMULATOR_INTERNAL_ERROR'
  | 'SIMULATOR_UNAVAILABLE';

export class SimulatorError extends AppError {
  simulatorHttpStatus: number;

  constructor(
    message: string,
    simulatorHttpStatus: number,
    code: SimulatorErrorCode | string,
    details?: unknown
  ) {
    const mappedStatus = mapSimulatorHttpStatus(simulatorHttpStatus, code);
    super(message, mappedStatus, code, details);
    this.simulatorHttpStatus = simulatorHttpStatus;
  }
}

function mapSimulatorHttpStatus(simStatus: number, code: string): number {
  if (code === 'SESSION_NOT_FOUND') return 404;
  if (code === 'SESSION_BUSY' || code === 'INVALID_SESSION_STATE') return 409;
  if (code === 'INVALID_APDU') return 422;
  if (code === 'SESSION_LIMIT_EXCEEDED') return 429;
  if (code === 'UNAUTHORIZED') return 502; // Service-to-service token misconfig
  if (simStatus >= 400 && simStatus < 500) return simStatus;
  return 502;
}

interface SimulatorEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface SimulatorHealthResponse {
  status: string;
}

export interface CreateSessionRequest {
  cardId?: string;
  profile: string;
  metadata?: Record<string, unknown>;
}

export interface CreateSessionResponse {
  sessionId: string;
  cardId?: string;
  status: 'READY' | 'APPLET_INSTALLED' | 'ACTIVE' | 'TERMINATED';
  createdAt: string;
  expiresAt: string;
}

export interface InstallAppletRequest {
  appletAid: string;
  packageAid?: string;
  installParameters?: string;
}

export interface InstallAppletResponse {
  sessionId: string;
  status: 'APPLET_INSTALLED' | 'ACTIVE';
  appletAid: string;
  installedAt: string;
}

export interface TransmitApduResponse {
  sessionId: string;
  command: string;
  response: string;
  data: string;
  sw1: string;
  sw2: string;
  statusWord: string;
  executionTimeMs: number;
}

export interface SessionStatusResponse {
  sessionId: string;
  cardId?: string;
  status: 'READY' | 'APPLET_INSTALLED' | 'ACTIVE' | 'TERMINATED';
  applet: {
    installed: boolean;
    selected: boolean;
    aid: string | null;
  };
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
}

export type ResetMode = 'RESET_CARD' | 'RECREATE';

export interface ResetSessionResponse {
  sessionId: string;
  status: 'READY' | 'APPLET_INSTALLED';
  resetMode: ResetMode;
  resetAt: string;
}

export interface TerminateSessionResponse {
  sessionId: string;
  status: 'TERMINATED';
  terminatedAt: string;
}

export class SimulatorClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly jwtSecret: string;
  private readonly timeoutMs: number;

  constructor(
    baseUrl = env.simulator.baseUrl,
    token = env.simulator.serviceToken,
    timeoutMs = 15000,
    jwtSecret = env.simulator.jwtSecret
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
    this.jwtSecret = jwtSecret;
    this.timeoutMs = timeoutMs;
  }

  private signInternalToken(scopes: SimulatorScope[]): string {
    return jwt.sign(
      {
        sub: 'smart-card-backend',
        role: 'SYSTEM',
        scopes,
      },
      this.jwtSecret,
      {
        algorithm: 'HS256',
        expiresIn: 60,
      }
    );
  }

  private resolveApduScopes(commandHex: string): SimulatorScope[] {
    const normalized = commandHex.replace(/\s+/g, '').toUpperCase();
    const ins = normalized.length >= 4 ? normalized.slice(2, 4) : '';
    if (ins === '10' || ins === '30') {
      return ['card:use', 'card:provision'];
    }
    if (ins === '23' || ins === '60' || ins === '61' || ins === '62') {
      return ['card:use', 'card:admin'];
    }
    return ['card:use'];
  }

  private async request<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      requireAuth?: boolean;
      scopes?: SimulatorScope[];
    } = {}
  ): Promise<T> {
    const { method = 'GET', body, requireAuth = true, scopes = ['card:use'] } = options;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (requireAuth) {
      headers['Authorization'] = `Bearer ${this.token}`;
      if (this.jwtSecret) {
        headers['X-Internal-Token'] = this.signInternalToken(scopes);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: unknown = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = rawText;
        }
      }

      if (!response.ok) {
        const errEnvelope = parsed as SimulatorEnvelope<unknown> | null;
        const code = errEnvelope?.error?.code ?? this.defaultErrorCode(response.status);
        const message =
          errEnvelope?.error?.message ??
          `Simulator request failed with HTTP ${response.status}`;
        throw new SimulatorError(message, response.status, code, errEnvelope?.error?.details);
      }

      // Health endpoint does not wrap in { success, data }
      if (!requireAuth && path === '/actuator/health') {
        return parsed as T;
      }

      const envelope = parsed as SimulatorEnvelope<T>;
      if (!envelope || envelope.success !== true || envelope.data === undefined) {
        throw new SimulatorError(
          envelope?.error?.message ?? 'Unexpected response from Simulator',
          response.status,
          envelope?.error?.code ?? 'SIMULATOR_INTERNAL_ERROR',
          envelope?.error?.details
        );
      }

      return envelope.data;
    } catch (err) {
      if (err instanceof SimulatorError) {
        throw err;
      }
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Simulator request timed out'
          : `Unable to reach Simulator service: ${err instanceof Error ? err.message : 'Unknown error'}`;
      throw new SimulatorError(message, 503, 'SIMULATOR_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
    }
  }

  private defaultErrorCode(httpStatus: number): SimulatorErrorCode {
    switch (httpStatus) {
      case 400:
        return 'INVALID_REQUEST';
      case 401:
        return 'UNAUTHORIZED';
      case 404:
        return 'SESSION_NOT_FOUND';
      case 409:
        return 'SESSION_BUSY';
      case 413:
        return 'APDU_TOO_LARGE';
      case 422:
        return 'INVALID_APDU';
      case 429:
        return 'SESSION_LIMIT_EXCEEDED';
      default:
        return 'SIMULATOR_INTERNAL_ERROR';
    }
  }

  /** 1. GET /actuator/health */
  async checkHealth(): Promise<SimulatorHealthResponse> {
    return this.request<SimulatorHealthResponse>('/actuator/health', {
      method: 'GET',
      requireAuth: false,
    });
  }

  /** 2. POST /api/v1/simulators */
  async createSession(payload: CreateSessionRequest): Promise<CreateSessionResponse> {
    return this.request<CreateSessionResponse>('/api/v1/simulators', {
      method: 'POST',
      body: payload,
    });
  }

  /** 3. POST /api/v1/simulators/{sessionId}/applet/install */
  async installApplet(
    sessionId: string,
    payload: InstallAppletRequest
  ): Promise<InstallAppletResponse> {
    return this.request<InstallAppletResponse>(
      `/api/v1/simulators/${encodeURIComponent(sessionId)}/applet/install`,
      {
        method: 'POST',
        body: payload,
        scopes: ['card:provision'],
      }
    );
  }

  /** 4. POST /api/v1/simulators/{sessionId}/apdu */
  async transmitApdu(sessionId: string, commandHex: string): Promise<TransmitApduResponse> {
    return this.request<TransmitApduResponse>(
      `/api/v1/simulators/${encodeURIComponent(sessionId)}/apdu`,
      {
        method: 'POST',
        body: { command: commandHex.toUpperCase() },
        scopes: this.resolveApduScopes(commandHex),
      }
    );
  }

  /** 5. GET /api/v1/simulators/{sessionId}/status */
  async getSessionStatus(sessionId: string): Promise<SessionStatusResponse> {
    return this.request<SessionStatusResponse>(
      `/api/v1/simulators/${encodeURIComponent(sessionId)}/status`,
      {
        method: 'GET',
        scopes: ['card:use'],
      }
    );
  }

  /** 6. POST /api/v1/simulators/{sessionId}/reset */
  async resetSession(sessionId: string, mode: ResetMode): Promise<ResetSessionResponse> {
    return this.request<ResetSessionResponse>(
      `/api/v1/simulators/${encodeURIComponent(sessionId)}/reset`,
      {
        method: 'POST',
        body: { mode },
        scopes: mode === 'RECREATE' ? ['card:use', 'card:admin'] : ['card:use'],
      }
    );
  }

  /** 7. DELETE /api/v1/simulators/{sessionId} */
  async terminateSession(sessionId: string): Promise<TerminateSessionResponse> {
    return this.request<TerminateSessionResponse>(
      `/api/v1/simulators/${encodeURIComponent(sessionId)}`,
      {
        method: 'DELETE',
        scopes: ['card:use'],
      }
    );
  }
}

export const simulatorClient = new SimulatorClient();
