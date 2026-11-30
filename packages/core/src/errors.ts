/**
 * Error codes and HTTP statuses defined in docs/API_CONTRACT.md.
 */
export const ERROR_HTTP_STATUS = {
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  VEHICLE_BUSY: 409,
  VEHICLE_INACTIVE: 409,
  DRIVER_HAS_ACTIVE_TRIP: 409,
  TRIP_NOT_ACTIVE: 409,
  ODOMETER_TOO_LOW: 422,
  ODOMETER_OUT_OF_RANGE: 422,
  REASON_REQUIRED: 422,
  IDEMPOTENCY_CONFLICT: 409,
  MUST_CHANGE_PASSWORD: 403,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_HTTP_STATUS;

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = ERROR_HTTP_STATUS[code];
    if (details !== undefined) {
      this.details = details;
    }
  }

  toJSON(): { error: { code: ErrorCode; message: string; details?: Record<string, unknown> } } {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
