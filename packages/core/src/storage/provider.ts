import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv } from "../env";
import { AppError } from "../errors";

export interface CreateUploadUrlParams {
  storageKey: string;
  mime: string;
  sizeBytes: number;
  expiresInSeconds?: number;
}

export interface PresignedUrlResult {
  url: string;
  expiresAt: Date;
}

export interface StorageProvider {
  createUploadUrl(params: CreateUploadUrlParams): Promise<PresignedUrlResult>;
  createDownloadUrl(storageKey: string, expiresInSeconds?: number): Promise<PresignedUrlResult>;
  delete(storageKey: string): Promise<void>;
}

interface LocalTokenPayload {
  op: "put" | "get";
  key: string;
  mime?: string;
  maxBytes?: number;
  exp: number;
}

function signToken(payload: LocalTokenPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyLocalStorageToken(token: string, secret: string): LocalTokenPayload {
  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new AppError("FORBIDDEN", "Invalid storage token");
  }
  const [body, sig] = parts as [string, string];
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError("FORBIDDEN", "Invalid storage signature");
  }
  const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LocalTokenPayload;
  if (Date.now() > parsed.exp) {
    throw new AppError("FORBIDDEN", "Storage URL has expired");
  }
  return parsed;
}

function resolveSafeLocalPath(baseDir: string, storageKey: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, storageKey);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new AppError("FORBIDDEN", "Invalid storage key");
  }
  return resolved;
}

export class LocalDiskStorageProvider implements StorageProvider {
  constructor(
    private readonly baseDir: string,
    private readonly secret: string,
    private readonly baseUrlPath = "/api/v1/attachments/local",
  ) {}

  async createUploadUrl(params: CreateUploadUrlParams): Promise<PresignedUrlResult> {
    const ttl = params.expiresInSeconds ?? 300;
    const expiresAt = new Date(Date.now() + ttl * 1000);
    const token = signToken(
      {
        op: "put",
        key: params.storageKey,
        mime: params.mime,
        maxBytes: params.sizeBytes,
        exp: expiresAt.getTime(),
      },
      this.secret,
    );
    return {
      url: `${this.baseUrlPath}?token=${encodeURIComponent(token)}`,
      expiresAt,
    };
  }

  async createDownloadUrl(storageKey: string, expiresInSeconds = 300): Promise<PresignedUrlResult> {
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
    const token = signToken(
      {
        op: "get",
        key: storageKey,
        exp: expiresAt.getTime(),
      },
      this.secret,
    );
    return {
      url: `${this.baseUrlPath}?token=${encodeURIComponent(token)}`,
      expiresAt,
    };
  }

  async delete(storageKey: string): Promise<void> {
    const target = resolveSafeLocalPath(this.baseDir, storageKey);
    try {
      await unlink(target);
    } catch {
      // Ignore missing files on delete
    }
  }

  async writeFile(storageKey: string, data: Buffer): Promise<void> {
    const target = resolveSafeLocalPath(this.baseDir, storageKey);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }

  async readFile(storageKey: string): Promise<Buffer> {
    const target = resolveSafeLocalPath(this.baseDir, storageKey);
    try {
      return await readFile(target);
    } catch {
      throw new AppError("NOT_FOUND", "Attachment file not found");
    }
  }
}

export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    options: {
      region: string;
      endpoint?: string | undefined;
      accessKeyId: string;
      secretAccessKey: string;
    },
  ) {
    this.client = new S3Client({
      region: options.region,
      ...(options.endpoint ? { endpoint: options.endpoint, forcePathStyle: true } : {}),
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
    });
  }

  async createUploadUrl(params: CreateUploadUrlParams): Promise<PresignedUrlResult> {
    const ttl = params.expiresInSeconds ?? 300;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.storageKey,
      ContentType: params.mime,
      ContentLength: params.sizeBytes,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: ttl });
    return {
      url,
      expiresAt: new Date(Date.now() + ttl * 1000),
    };
  }

  async createDownloadUrl(storageKey: string, expiresInSeconds = 300): Promise<PresignedUrlResult> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: storageKey,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return {
      url,
      expiresAt: new Date(Date.now() + expiresInSeconds * 1000),
    };
  }

  async delete(storageKey: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      }),
    );
  }
}

export function getStorageProvider(): StorageProvider {
  const env = getEnv();
  if (env.STORAGE_DRIVER === "s3") {
    if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new Error("S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required for s3 storage");
    }
    return new S3StorageProvider(env.S3_BUCKET, {
      region: env.S3_REGION ?? "ap-south-1",
      endpoint: env.S3_ENDPOINT,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    });
  }

  const localDir = env.STORAGE_LOCAL_DIR ?? path.resolve(process.cwd(), ".vkm-uploads");
  return new LocalDiskStorageProvider(localDir, env.SESSION_SECRET);
}
