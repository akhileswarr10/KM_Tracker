import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, Prisma, type PrismaClient } from "./index";

function resolveDatabaseUrl(): string {
  const envUrl = process.env["DATABASE_URL"];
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
  throw new Error("DATABASE_URL is not set for @vkm/db integration tests");
}

describe("Database invariants (real Postgres)", () => {
  let prisma: PrismaClient;
  const createdTripIds: string[] = [];
  const createdVehicleIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdAttachmentIds: string[] = [];

  beforeAll(async () => {
    prisma = createPrismaClient(resolveDatabaseUrl());
    await prisma.$connect();
  }, 15_000);

  afterEach(async () => {
    if (createdAttachmentIds.length > 0) {
      await prisma.attachment.deleteMany({
        where: { id: { in: createdAttachmentIds.splice(0) } },
      });
    }
    if (createdTripIds.length > 0) {
      await prisma.trip.deleteMany({
        where: { id: { in: createdTripIds.splice(0) } },
      });
    }
    if (createdVehicleIds.length > 0) {
      await prisma.vehicle.deleteMany({
        where: { id: { in: createdVehicleIds.splice(0) } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds.splice(0) } },
      });
    }
  }, 15_000);

  afterAll(async () => {
    await prisma.$disconnect();
  }, 15_000);

  async function createTestUser(suffix: string) {
    const user = await prisma.user.create({
      data: {
        loginId: `test-driver-${suffix}-${randomUUID()}`,
        name: `Test Driver ${suffix}`,
        role: "DRIVER",
        passwordHash: "argon2id-test-hash",
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  async function createTestVehicle(suffix: string, initialOdometer = 1000) {
    const vehicle = await prisma.vehicle.create({
      data: {
        registrationNo: `KA01TEST-${suffix}-${randomUUID().slice(0, 8)}`,
        name: `Test Vehicle ${suffix}`,
        brand: "Tata",
        model: "Ace",
        type: "LCV",
        fuelType: "DIESEL",
        initialOdometer,
        currentOdometer: initialOdometer,
      },
    });
    createdVehicleIds.push(vehicle.id);
    return vehicle;
  }

  it("TR-2 rejects a second ACTIVE trip for the same vehicle", async () => {
    const driver1 = await createTestUser("v1");
    const driver2 = await createTestUser("v2");
    const vehicle = await createTestVehicle("v1");

    const firstTrip = await prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver1.id,
        startKm: 1000,
        startedAt: new Date(),
        status: "ACTIVE",
      },
    });
    createdTripIds.push(firstTrip.id);

    await expect(
      prisma.trip.create({
        data: {
          vehicleId: vehicle.id,
          driverId: driver2.id,
          startKm: 1005,
          startedAt: new Date(),
          status: "ACTIVE",
        },
      }),
    ).rejects.toThrowError(Prisma.PrismaClientKnownRequestError);

    try {
      await prisma.trip.create({
        data: {
          vehicleId: vehicle.id,
          driverId: driver2.id,
          startKm: 1005,
          startedAt: new Date(),
          status: "ACTIVE",
        },
      });
      expect.unreachable("Expected P2002 unique violation");
    } catch (err) {
      expect(err).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((err as Prisma.PrismaClientKnownRequestError).code).toBe("P2002");
    }
  }, 15_000);

  it("TR-2 rejects a second ACTIVE trip for the same driver", async () => {
    const driver = await createTestUser("d1");
    const vehicle1 = await createTestVehicle("d1");
    const vehicle2 = await createTestVehicle("d2");

    const firstTrip = await prisma.trip.create({
      data: {
        vehicleId: vehicle1.id,
        driverId: driver.id,
        startKm: 1000,
        startedAt: new Date(),
        status: "ACTIVE",
      },
    });
    createdTripIds.push(firstTrip.id);

    try {
      await prisma.trip.create({
        data: {
          vehicleId: vehicle2.id,
          driverId: driver.id,
          startKm: 1000,
          startedAt: new Date(),
          status: "ACTIVE",
        },
      });
      expect.unreachable("Expected P2002 unique violation");
    } catch (err) {
      expect(err).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((err as Prisma.PrismaClientKnownRequestError).code).toBe("P2002");
    }
  }, 15_000);

  it("trips_km_order CHECK rejects a trip where endKm < startKm", async () => {
    const driver = await createTestUser("km");
    const vehicle = await createTestVehicle("km");

    await expect(
      prisma.trip.create({
        data: {
          vehicleId: vehicle.id,
          driverId: driver.id,
          startKm: 1050,
          endKm: 1040,
          distanceKm: -10,
          startedAt: new Date(),
          endedAt: new Date(),
          status: "CLOSED",
        },
      }),
    ).rejects.toThrowError(/trips_km_order/);
  }, 15_000);

  it("trips_active_no_end CHECK rejects an ACTIVE trip with non-null endKm", async () => {
    const driver = await createTestUser("act");
    const vehicle = await createTestVehicle("act");

    await expect(
      prisma.trip.create({
        data: {
          vehicleId: vehicle.id,
          driverId: driver.id,
          startKm: 1000,
          endKm: 1020,
          startedAt: new Date(),
          status: "ACTIVE",
        },
      }),
    ).rejects.toThrowError(/trips_active_no_end/);
  }, 15_000);

  it("vehicle_odometer_ok CHECK rejects currentOdometer < initialOdometer", async () => {
    await expect(
      prisma.vehicle.create({
        data: {
          registrationNo: `KA01BAD-${randomUUID().slice(0, 8)}`,
          name: "Bad Odometer Vehicle",
          brand: "Tata",
          model: "Ace",
          type: "LCV",
          fuelType: "DIESEL",
          initialOdometer: 5000,
          currentOdometer: 4999,
        },
      }),
    ).rejects.toThrowError(/vehicle_odometer_ok/);
  }, 15_000);

  it("attachment_one_parent CHECK rejects Attachment with zero parents", async () => {
    const uploader = await createTestUser("att0");

    await expect(
      prisma.attachment.create({
        data: {
          kind: "OTHER",
          storageKey: `test/${randomUUID()}.jpg`,
          mime: "image/jpeg",
          sizeBytes: 1024,
          uploadedById: uploader.id,
        },
      }),
    ).rejects.toThrowError(/attachment_one_parent/);
  }, 15_000);

  it("AuditLog trigger rejects UPDATE and DELETE at the database level", async () => {
    const log = await prisma.auditLog.create({
      data: {
        actorId: null,
        action: "INVARIANT_TEST",
        entityType: "Test",
        entityId: randomUUID(),
        requestId: randomUUID(),
      },
    });

    await expect(
      prisma.$executeRaw`UPDATE "AuditLog" SET action = 'TAMPERED' WHERE id = ${log.id}`,
    ).rejects.toThrowError(/AuditLog is append-only/);

    await expect(
      prisma.$executeRaw`DELETE FROM "AuditLog" WHERE id = ${log.id}`,
    ).rejects.toThrowError(/AuditLog is append-only/);
  }, 15_000);
});
