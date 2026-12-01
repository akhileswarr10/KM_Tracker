import { z } from "zod";

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const optionalNonEmpty = z
  .string()
  .trim()
  .transform((val) => (val === "" ? undefined : val))
  .optional();

export const envSchema = z.object({
  DATABASE_URL: z
    .string({ required_error: "DATABASE_URL is required" })
    .trim()
    .min(1, "DATABASE_URL must not be empty"),
  DIRECT_URL: optionalNonEmpty,
  APP_TIMEZONE: z
    .string()
    .trim()
    .default("Asia/Kolkata")
    .refine(isValidTimeZone, {
      message: "APP_TIMEZONE must be a valid IANA timezone (e.g. Asia/Kolkata)",
    }),
  SESSION_SECRET: z
    .string({ required_error: "SESSION_SECRET is required" })
    .min(32, "SESSION_SECRET must be at least 32 characters"),
  CRON_SECRET: z
    .string({ required_error: "CRON_SECRET is required" })
    .min(16, "CRON_SECRET must be at least 16 characters"),
  STORAGE_DRIVER: z.enum(["local", "s3"], {
    errorMap: () => ({ message: "STORAGE_DRIVER must be 'local' or 's3'" }),
  }),
  STORAGE_LOCAL_DIR: optionalNonEmpty,
  S3_ENDPOINT: optionalNonEmpty,
  S3_REGION: optionalNonEmpty,
  S3_BUCKET: optionalNonEmpty,
  S3_ACCESS_KEY_ID: optionalNonEmpty,
  S3_SECRET_ACCESS_KEY: optionalNonEmpty,
  ERROR_MONITOR_WEBHOOK_URL: optionalNonEmpty,
});

export type Env = z.infer<typeof envSchema>;

/**
 * Parses and validates environment variables.
 * Throws an Error with a readable list of invalid/missing fields on failure.
 */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => {
        const key = issue.path.length > 0 ? issue.path.join(".") : "env";
        return `  - ${key}: ${issue.message}`;
      })
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}

let cachedEnv: Env | null = null;

/**
 * Returns the validated process environment, parsing and caching it on first call.
 */
export function getEnv(): Env {
  if (cachedEnv === null) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

/**
 * Clears the cached environment (for tests).
 */
export function resetEnvCache(): void {
  cachedEnv = null;
}
