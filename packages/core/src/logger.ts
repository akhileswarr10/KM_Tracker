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
