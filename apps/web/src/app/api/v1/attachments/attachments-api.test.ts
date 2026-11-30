import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword, LocalDiskStorageProvider } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import {
  createAttachmentUrlHandler,
  createConfirmAttachmentHandler,
  createRequestUploadUrlHandler,
  handleLocalStorageGet,
  handleLocalStoragePut,
} from "@/lib/api/attachment-handlers";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import { createCreateExpenseHandler } from "@/lib/api/expense-handlers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

async function loginBearer(db: TestDbContext, loginId: string, password: string): Promise<string> {
  const loginHandler = createLoginHandler(db.prisma, TEST_SECRET);
  const res = await loginHandler(
    new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ loginId, password, client: "mobile" }),
    }),
  );
  const json = (await res.json()) as { data: { token: string } };
  return json.data.token;
}

describe("/api/v1/attachments presigned flow (bearer-only)", () => {
  let db: TestDbContext;
  const localDir = path.join(os.tmpdir(), `vkm-api-uploads-${randomUUID().slice(0, 8)}`);

  beforeAll(async () => {
    process.env["STORAGE_DRIVER"] = "local";
    process.env["STORAGE_LOCAL_DIR"] = localDir;
    process.env["SESSION_SECRET"] = TEST_SECRET;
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

  it("D2: bearer-only client uploads via presigned PUT, confirms to expense, and blocks other driver", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "driver_att_a",
      passwordHash: passHash,
      role: "DRIVER",
    });
    await createUser(db.prisma, {
      loginId: "driver_att_b",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const tokenA = await loginBearer(db, "driver_att_a", "pass-123456");
    const tokenB = await loginBearer(db, "driver_att_b", "pass-123456");

    const storage = new LocalDiskStorageProvider(localDir, TEST_SECRET);
    const uploadUrlHandler = createRequestUploadUrlHandler(db.prisma, storage);
    const confirmHandler = createConfirmAttachmentHandler(db.prisma);
    const downloadUrlHandler = createAttachmentUrlHandler(db.prisma, storage);
    const expenseHandler = createCreateExpenseHandler(db.prisma);

    // 1. Create an expense
    const expRes = await expenseHandler(
      new NextRequest("http://localhost:3000/api/v1/expenses", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokenA}`,
          "idempotency-key": randomUUID(),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          category: "FUEL",
          amount: "500.00",
          expenseDate: "2026-02-10",
        }),
      }),
    );
    const expJson = (await expRes.json()) as { data: { id: string } };

    // 2. Request presigned upload URL
    const reqUrlRes = await uploadUrlHandler(
      new NextRequest("http://localhost:3000/api/v1/attachments/upload-url", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokenA}`,
          "idempotency-key": randomUUID(),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "RECEIPT",
          mime: "image/jpeg",
          sizeBytes: 12,
        }),
      }),
    );
    expect(reqUrlRes.status).toBe(201);
    const reqUrlJson = (await reqUrlRes.json()) as {
      data: { attachmentId: string; uploadUrl: string };
    };

    // 3. PUT bytes to presigned URL
    const payloadBytes = new TextEncoder().encode("hello-photo!");
    const putRes = await handleLocalStoragePut(
      new NextRequest(`http://localhost:3000${reqUrlJson.data.uploadUrl}`, {
        method: "PUT",
        body: payloadBytes,
      }),
      storage,
      TEST_SECRET,
    );
    expect(putRes.status).toBe(200);

    // 4. Confirm and link to expense
    const confirmRes = await confirmHandler(
      new NextRequest(
        `http://localhost:3000/api/v1/attachments/${reqUrlJson.data.attachmentId}/confirm`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${tokenA}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            parentType: "expense",
            parentId: expJson.data.id,
          }),
        },
      ),
      { params: Promise.resolve({ id: reqUrlJson.data.attachmentId }) },
    );
    expect(confirmRes.status).toBe(200);

    // 5. Driver B cannot get download URL
    const driverBRes = await downloadUrlHandler(
      new NextRequest(
        `http://localhost:3000/api/v1/attachments/${reqUrlJson.data.attachmentId}/url`,
        {
          headers: { authorization: `Bearer ${tokenB}` },
        },
      ),
      { params: Promise.resolve({ id: reqUrlJson.data.attachmentId }) },
    );
    expect(driverBRes.status).toBe(403);

    // 6. Driver A gets download URL and downloads exact bytes
    const driverARes = await downloadUrlHandler(
      new NextRequest(
        `http://localhost:3000/api/v1/attachments/${reqUrlJson.data.attachmentId}/url`,
        {
          headers: { authorization: `Bearer ${tokenA}` },
        },
      ),
      { params: Promise.resolve({ id: reqUrlJson.data.attachmentId }) },
    );
    expect(driverARes.status).toBe(200);
    const urlJson = (await driverARes.json()) as { data: { url: string } };

    const getRes = await handleLocalStorageGet(
      new NextRequest(`http://localhost:3000${urlJson.data.url}`),
      storage,
      TEST_SECRET,
    );
    expect(getRes.status).toBe(200);
    const downloaded = await getRes.text();
    expect(downloaded).toBe("hello-photo!");
  }, 30_000);
});
