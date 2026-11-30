import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  AppError,
  confirmAttachment,
  getAttachmentDownloadUrl,
  getEnv,
  LocalDiskStorageProvider,
  requestAttachmentUploadUrl,
  verifyLocalStorageToken,
  type ServiceContext,
  type StorageProvider,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import { confirmAttachmentSchema, requestUploadUrlSchema } from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof confirmAttachment>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createRequestUploadUrlHandler(prisma?: PrismaClient, storage?: StorageProvider) {
  return withApi(
    {
      auth: "required",
      idempotent: true,
      bodySchema: requestUploadUrlSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const result = await requestAttachmentUploadUrl(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        {
          kind: body.kind,
          mime: body.mime,
          sizeBytes: body.sizeBytes,
        },
        storage,
      );
      return {
        data: result,
        status: 201,
      };
    },
  );
}

export function createConfirmAttachmentHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      bodySchema: confirmAttachmentSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Attachment not found");
      }
      const confirmed = await confirmAttachment(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        {
          parentType: body.parentType,
          parentId: body.parentId,
        },
      );
      return { data: confirmed };
    },
  );
}

export function createAttachmentUrlHandler(prisma?: PrismaClient, storage?: StorageProvider) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Attachment not found");
      }
      const result = await getAttachmentDownloadUrl(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        storage,
      );
      return { data: result };
    },
  );
}

function getLocalProvider(): LocalDiskStorageProvider {
  const env = getEnv();
  const localDir = env.STORAGE_LOCAL_DIR ?? path.resolve(process.cwd(), ".vkm-uploads");
  return new LocalDiskStorageProvider(localDir, env.SESSION_SECRET);
}

export async function handleLocalStoragePut(
  request: NextRequest,
  storageOverride?: LocalDiskStorageProvider,
  secretOverride?: string,
): Promise<NextResponse> {
  try {
    const token = request.nextUrl.searchParams.get("token");
    if (!token) {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Missing token" } }, { status: 403 });
    }
    const secret = secretOverride ?? getEnv().SESSION_SECRET;
    const payload = verifyLocalStorageToken(token, secret);
    if (payload.op !== "put") {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Invalid operation" } }, { status: 403 });
    }

    const buf = Buffer.from(await request.arrayBuffer());
    if (payload.maxBytes !== undefined && buf.byteLength > payload.maxBytes) {
      return NextResponse.json(
        { error: { code: "VALIDATION_FAILED", message: "Uploaded file exceeds declared size" } },
        { status: 422 },
      );
    }

    const provider = storageOverride ?? getLocalProvider();
    await provider.writeFile(payload.key, buf);
    return new NextResponse(null, { status: 200 });
  } catch (err) {
    if (err instanceof AppError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "Upload failed" } },
      { status: 500 },
    );
  }
}

export async function handleLocalStorageGet(
  request: NextRequest,
  storageOverride?: LocalDiskStorageProvider,
  secretOverride?: string,
): Promise<NextResponse> {
  try {
    const token = request.nextUrl.searchParams.get("token");
    if (!token) {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Missing token" } }, { status: 403 });
    }
    const secret = secretOverride ?? getEnv().SESSION_SECRET;
    const payload = verifyLocalStorageToken(token, secret);
    if (payload.op !== "get") {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Invalid operation" } }, { status: 403 });
    }

    const provider = storageOverride ?? getLocalProvider();
    const data = await provider.readFile(payload.key);
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "cache-control": "private, max-age=60",
      },
    });
  } catch (err) {
    if (err instanceof AppError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "Download failed" } },
      { status: 500 },
    );
  }
}
