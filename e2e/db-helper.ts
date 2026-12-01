import path from "node:path";
import { hashPassword } from "@vkm/core";
import { PrismaClient } from "@vkm/db";

try {
  process.loadEnvFile(path.resolve(__dirname, "../.env"));
} catch {
  // Ignore when .env is absent in CI
}

const ALL_TABLES = [
  '"Attachment"',
  '"AuditLog"',
  '"Expense"',
  '"FuelRecord"',
  '"HandoverRecord"',
  '"IdempotencyKey"',
  '"MaintenanceRecord"',
  '"Notification"',
  '"RateLimitBucket"',
  '"Session"',
  '"Trip"',
  '"User"',
  '"Vehicle"',
  '"VehicleIssue"',
].join(", ");

export async function withE2eDb<T>(fn: (prisma: PrismaClient) => Promise<T>): Promise<T> {
  const prisma = new PrismaClient();
  try {
    return await fn(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

export async function resetAndSeedE2eBase(prisma: PrismaClient) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await prisma.$executeRawUnsafe(
        `TRUNCATE TABLE ${ALL_TABLES} RESTART IDENTITY CASCADE`,
      );
      break;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 250 * attempt));
    }
  }

  const adminHash = await hashPassword("AdminPass123");
  const tempDriverHash = await hashPassword("TempPass123");
  const driver2Hash = await hashPassword("DriverPass123");

  const admin = await prisma.user.create({
    data: {
      loginId: "e2e_admin",
      name: "E2E Admin",
      role: "ADMIN",
      passwordHash: adminHash,
      isActive: true,
      mustChangePassword: false,
    },
  });

  const driver1 = await prisma.user.create({
    data: {
      loginId: "e2e_driver1",
      name: "E2E Driver One",
      role: "DRIVER",
      passwordHash: tempDriverHash,
      isActive: true,
      mustChangePassword: true,
    },
  });

  const driver2 = await prisma.user.create({
    data: {
      loginId: "e2e_driver2",
      name: "E2E Driver Two",
      role: "DRIVER",
      passwordHash: driver2Hash,
      isActive: true,
      mustChangePassword: false,
    },
  });

  const vehicle1 = await prisma.vehicle.create({
    data: {
      registrationNo: "KL07E2E101",
      name: "E2E Bolero",
      brand: "Mahindra",
      model: "Bolero",
      type: "LCV",
      fuelType: "DIESEL",
      initialOdometer: 10000,
      currentOdometer: 10000,
      status: "ACTIVE",
      mileageMethod: "RESERVE_TO_RESERVE",
    },
  });

  const vehicle2 = await prisma.vehicle.create({
    data: {
      registrationNo: "KL07E2E102",
      name: "E2E Ace",
      brand: "Tata",
      model: "Ace",
      type: "LCV",
      fuelType: "DIESEL",
      initialOdometer: 20000,
      currentOdometer: 20000,
      status: "ACTIVE",
      mileageMethod: "FULL_TO_FULL",
    },
  });

  return { admin, driver1, driver2, vehicle1, vehicle2 };
}
