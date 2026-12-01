import pino, { type DestinationStream, type Logger } from "pino";

export interface CreateLoggerOptions {
  requestId?: string;
  level?: string;
  destination?: DestinationStream;
}

const REDACT_PATHS = [
  "password",
  "passwordHash",
  "token",
  "authorization",
  "cookie",
  "req.headers.authorization",
  "req.headers.cookie",
];

/**
 * Creates a structured pino logger. When requestId is provided, it is bound to every log line.
 */
export function createLogger(options: CreateLoggerOptions = {}): Logger {
  const base = pino(
    {
      level: options.level ?? process.env["LOG_LEVEL"] ?? "info",
      redact: {
        paths: REDACT_PATHS,
        censor: "[REDACTED]",
      },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    options.destination,
  );

  if (options.requestId !== undefined) {
    return base.child({ requestId: options.requestId });
  }
  return base;
}

export const logger = createLogger();
export type { Logger };

/**
 * Optional error-monitoring hook behind ERROR_MONITOR_WEBHOOK_URL.
 * Sends a minimal, secret-free payload with requestId for correlation.
 * Never throws or blocks the caller.
 */
export async function reportUnhandledError(
  err: unknown,
  context: { requestId: string; path: string; log?: Logger },
): Promise<void> {
  const webhookUrl = process.env["ERROR_MONITOR_WEBHOOK_URL"]?.trim();
  if (!webhookUrl) return;

  const message = err instanceof Error ? err.message : "Unhandled error";
  const name = err instanceof Error ? err.name : "Error";

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId: context.requestId,
        path: context.path,
        name,
        message,
        timestamp: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(2_000),
    });
  } catch (hookErr) {
    context.log?.warn({ err: hookErr }, "Error monitoring webhook failed");
  }
}
