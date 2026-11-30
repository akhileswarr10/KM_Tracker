import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { createExpense } from "../expenses";
import { LocalDiskStorageProvider, S3StorageProvider } from "../storage";
import { endTrip, startTrip } from "../trips";
import {
  confirmAttachment,
  getAttachmentDownloadUrl,
  requestAttachmentUploadUrl,
} from "./service";

function makeCtx(user: {
  id: string;
  role: "ADMIN" | "DRIVER";
  name: string;
  loginId: string;
}): ServiceContext {
  return {
    user: {
      id: user.id,
      role: user.role,
      name: user.name,
      loginId: user.loginId,
      isActive: true,
      mustChangePassword: false,
    },
    sessionId: `sess-${user.id}`,
    requestId: `req-${user.id}`,
  };
}

describe("attachments, StorageProvider, and odometer photos (D2, D3)", () => {
  let db: TestDbContext;
  const localStorage = new LocalDiskStorageProvider(
    path.join(os.tmpdir(), "vkm-test-uploads"),
    "test-session-secret-must-be-at-least-32-chars",
  );

  beforeAll(async () => {
    db = await setupTestDb();
  }, 60_000);

  beforeEach(async () => {
    await db.reset();
  }, 15_000);

  afterAll(async () => {
    if (db) {
      await db.teardown();
    }
  }, 30_000);

  it("D2: S3StorageProvider generates presigned PUT and GET URLs without network", async () => {
    const s3 = new S3StorageProvider("vkm-test-bucket", {
      region: "ap-south-1",
      accessKeyId: "test-access-key",
      secretAccessKey: "test-secret-key",
    });

    const put = await s3.createUploadUrl({
      storageKey: "attachments/u1/a1.jpg",
      mime: "image/jpeg",
      sizeBytes: 1024,
    });
    expect(put.url).toContain("vkm-test-bucket");
    expect(put.url).toContain("X-Amz-Signature=");

    const get = await s3.createDownloadUrl("attachments/u1/a1.jpg");
    expect(get.url).toContain("X-Amz-Signature=");
  });

  it("D2: rejects oversized/disallowed files and blocks another driver from reading attachment URL", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driverA = await createUser(db.prisma, { role: "DRIVER" });
    const driverB = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    await expect(
      requestAttachmentUploadUrl(
        db.prisma,
        makeCtx(driverA),
        { kind: "RECEIPT", mime: "image/jpeg", sizeBytes: 9 * 1024 * 1024 },
        localStorage,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" } satisfies Partial<AppError>);

    await expect(
      requestAttachmentUploadUrl(
        db.prisma,
        makeCtx(driverA),
        { kind: "RECEIPT", mime: "text/plain", sizeBytes: 100 },
        localStorage,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" } satisfies Partial<AppError>);

    const expense = await createExpense(db.prisma, makeCtx(driverA), {
      vehicleId: vehicle.id,
      category: "FUEL",
      amount: "500.00",
      expenseDate: "2026-02-10",
    });

    const upload = await requestAttachmentUploadUrl(
      db.prisma,
      makeCtx(driverA),
      { kind: "RECEIPT", mime: "image/png", sizeBytes: 2048 },
      localStorage,
    );

    const confirmed = await confirmAttachment(db.prisma, makeCtx(driverA), upload.attachmentId, {
      parentType: "expense",
      parentId: expense.id,
    });
    expect(confirmed.expenseId).toBe(expense.id);

    // Owner and admin can fetch download URL; Driver B gets FORBIDDEN
    const ownerUrl = await getAttachmentDownloadUrl(
      db.prisma,
      makeCtx(driverA),
      confirmed.id,
      localStorage,
    );
    expect(ownerUrl.url).toContain("/api/v1/attachments/local?token=");

    const adminUrl = await getAttachmentDownloadUrl(
      db.prisma,
      makeCtx(admin),
      confirmed.id,
      localStorage,
    );
    expect(adminUrl.url).toContain("/api/v1/attachments/local?token=");

    await expect(
      getAttachmentDownloadUrl(db.prisma, makeCtx(driverB), confirmed.id, localStorage),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);
  }, 30_000);

  it("D3: vehicle with requireOdometerPhoto rejects startTrip without photo and links photo without auto-verifying late closures", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
      requireOdometerPhoto: true,
    });

    // Reject start without photo
    await expect(
      startTrip(db.prisma, makeCtx(driver), {
        vehicleId: vehicle.id,
        startKm: 1000,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" } satisfies Partial<AppError>);

    // Upload start photo and start trip
    const startUpload = await requestAttachmentUploadUrl(
      db.prisma,
      makeCtx(driver),
      { kind: "ODOMETER_START", mime: "image/jpeg", sizeBytes: 1024 },
      localStorage,
    );
    const t0 = new Date("2026-02-01T08:00:00.000Z");
    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      {
        vehicleId: vehicle.id,
        startKm: 1000,
        odometerPhotoId: startUpload.attachmentId,
      },
      { now: t0 },
    );

    // Late close (> 16h) with end photo: photo does NOT auto-verify the trip
    const endUpload = await requestAttachmentUploadUrl(
      db.prisma,
      makeCtx(driver),
      { kind: "ODOMETER_END", mime: "image/jpeg", sizeBytes: 1024 },
      localStorage,
    );
    const tLate = new Date("2026-02-02T12:00:00.000Z");
    const closed = await endTrip(
      db.prisma,
      makeCtx(driver),
      trip.id,
      { endKm: 1120, odometerPhotoId: endUpload.attachmentId },
      { now: tLate },
    );
    expect(closed.isVerified).toBe(false);
    expect(closed.reviewStatus).toBe("PENDING");

    const tripAttachments = await db.prisma.attachment.findMany({
      where: { tripId: trip.id },
    });
    expect(tripAttachments).toHaveLength(2);
  }, 30_000);
});
