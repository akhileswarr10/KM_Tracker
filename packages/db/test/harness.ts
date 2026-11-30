import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { createPrismaClient, type PrismaClient } from "../src/index";

const execFileAsync = promisify(execFile);

const ALL_TABLES = [
  '"Attachment"',
  '"AuditLog"',
  '"FuelRecord"',
  '"HandoverRecord"',
  '"IdempotencyKey"',
  '"MaintenanceRecord"',
  '"Notification"',
  '"Session"',
  '"Trip"',
  '"VehicleIssue"',
  '"Expense"',
  '"Vehicle"',
  '"User"',
  '"RateLimitBucket"',
].join(", ");

export function resolveBaseDatabaseUrl(): string {
  const envUrl = process.env["DATABASE_URL_TEST"] ?? process.env["DATABASE_URL"];
  if (envUrl) {
    return envUrl;
  }
  const envCandidates = [
    resolve(__dirname, "../.env"),
    resolve(__dirname, "../../../.env"),
  ];
  for (const envPath of envCandidates) {
    try {
      const raw = readFileSync(envPath, "utf8");
      const match = /^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m.exec(raw);
      if (match?.[1]) {
        return match[1];
      }
    } catch {
      // try next candidate
    }
  }
  throw new Error("DATABASE_URL_TEST or DATABASE_URL must be set for database tests");
}

function withSchemaParam(baseUrl: string, schemaName: string): string {
  const parsed = new URL(baseUrl);
  parsed.searchParams.set("schema", schemaName);
  if (!parsed.searchParams.has("connect_timeout")) {
    parsed.searchParams.set("connect_timeout", "10");
  }
  if (!parsed.searchParams.has("pool_timeout")) {
    parsed.searchParams.set("pool_timeout", "20");
  }
  return parsed.toString();
}

export interface TestDbContext {
  prisma: PrismaClient;
  schemaName: string;
  databaseUrl: string;
  /** Truncate all tables between tests while preserving schema and migrations. */
  reset: () => Promise<void>;
  /** Disconnect client and drop the isolated test schema. */
  teardown: () => Promise<void>;
}

/**
 * Create a fresh PostgreSQL schema for this test run, apply all Prisma migrations,
 * and return a connected client with `reset()` and `teardown()` helpers.
 */
export async function setupTestDb(): Promise<TestDbContext> {
  const baseUrl = resolveBaseDatabaseUrl();
  const schemaName = `test_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const adminClient = createPrismaClient(baseUrl);

  await adminClient.$connect();
  await adminClient.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);

  const testUrl = withSchemaParam(baseUrl, schemaName);
  const dbPackageDir = resolve(__dirname, "..");

  try {
    await execFileAsync(
      process.platform === "win32" ? "pnpm.cmd" : "pnpm",
      ["exec", "prisma", "migrate", "deploy", "--schema=prisma/schema.prisma"],
      {
        cwd: dbPackageDir,
        env: {
          ...process.env,
          DATABASE_URL: testUrl,
          PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: "1",
        },
        shell: process.platform === "win32",
      },
    );
  } catch (err) {
    await adminClient.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await adminClient.$disconnect();
    throw err;
  }

  const prisma = createPrismaClient(testUrl);
  await prisma.$connect();

  return {
    prisma,
    schemaName,
    databaseUrl: testUrl,
    async reset(): Promise<void> {
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${ALL_TABLES} RESTART IDENTITY CASCADE`);
    },
    async teardown(): Promise<void> {
      await prisma.$disconnect();
      await adminClient.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await adminClient.$disconnect();
    },
  };
}
