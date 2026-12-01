import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { createPrismaClient, type PrismaClient } from "@vkm/db";
import { audit } from "./audit";
import { hashPassword } from "./auth";

export interface BootstrapAdminInput {
  loginId: string;
  name: string;
  password: string;
}

export async function bootstrapAdminUser(
  prisma: PrismaClient,
  input: BootstrapAdminInput,
) {
  const loginId = input.loginId.trim();
  const name = input.name.trim();
  if (loginId.length < 3) {
    throw new Error("loginId must be at least 3 characters.");
  }
  if (!name) {
    throw new Error("Display name is required.");
  }
  if (input.password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }

  const existing = await prisma.user.findUnique({ where: { loginId } });
  if (existing) {
    throw new Error(`User with loginId "${loginId}" already exists.`);
  }

  const passwordHash = await hashPassword(input.password);
  const requestId = `cli-create-admin-${randomUUID()}`;

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        loginId,
        name,
        role: "ADMIN",
        passwordHash,
        isActive: true,
        mustChangePassword: false,
      },
      select: {
        id: true,
        loginId: true,
        name: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await audit.record(tx, {
      actorId: null,
      action: "USER_CREATED",
      entityType: "User",
      entityId: user.id,
      after: {
        loginId: user.loginId,
        name: user.name,
        role: user.role,
        isActive: user.isActive,
      },
      reason: "Initial admin bootstrap via create-admin script",
      requestId,
    });

    return user;
  });
}

function promptLine(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    let muted = false;
    const mutableStdout = new Writable({
      write(chunk, _encoding, callback) {
        if (!muted) {
          process.stdout.write(chunk);
        }
        callback();
      },
    });

    const rl = createInterface({
      input: process.stdin,
      output: mutableStdout,
      terminal: true,
    });

    process.stdout.write(question);
    muted = hidden;
    rl.question("", (answer) => {
      rl.close();
      if (hidden) {
        process.stdout.write("\n");
      }
      resolve(answer.trim());
    });
  });
}

async function main() {
  if (process.argv.length > 2) {
    console.error("Do not pass credentials on the command line. Run without arguments.");
    process.exit(1);
  }

  const loginId = await promptLine("Admin loginId (e.g. admin): ");
  const name = await promptLine("Admin display name: ");
  const password = await promptLine("Password (min 8 chars, hidden): ", true);
  const confirm = await promptLine("Confirm password (hidden): ", true);
  if (password !== confirm) {
    console.error("Passwords do not match.");
    process.exit(1);
  }

  const prisma = createPrismaClient();
  try {
    const created = await bootstrapAdminUser(prisma, { loginId, name, password });
    process.stdout.write(`Created admin user "${created.loginId}" (id: ${created.id}).\n`);
  } finally {
    await prisma.$disconnect();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  void main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : "Failed to create admin user.");
    process.exit(1);
  });
}
