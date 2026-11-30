import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  vkmPrismaClient?: PrismaClient;
};

/**
 * Create a new typed PrismaClient instance, optionally overriding the database URL.
 */
export function createPrismaClient(databaseUrl?: string): PrismaClient {
  if (databaseUrl !== undefined) {
    return new PrismaClient({
      datasources: { db: { url: databaseUrl } },
    });
  }
  return new PrismaClient();
}

/**
 * Return a shared PrismaClient singleton (reused across HMR reloads in development).
 */
export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.vkmPrismaClient) {
    globalForPrisma.vkmPrismaClient = createPrismaClient();
  }
  return globalForPrisma.vkmPrismaClient;
}
