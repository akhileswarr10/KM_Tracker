import { randomBytes } from "node:crypto";
import { Prisma, type PrismaClient, type Role, type User } from "@vkm/db";
import { audit } from "../audit";
import { hashPassword, requireAdmin, type ServiceContext } from "../auth";
import { AppError } from "../errors";

const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const TEMP_PASSWORD_LENGTH = 12;

export interface UserTripSeam {
  hasActiveTripForDriver(
    tx: Prisma.TransactionClient | PrismaClient,
    driverId: string,
  ): Promise<boolean>;
}

export const defaultUserTripSeam: UserTripSeam = {
  async hasActiveTripForDriver(tx, driverId) {
    const count = await tx.trip.count({
      where: { driverId, status: "ACTIVE" },
    });
    return count > 0;
  },
};

export interface SafeUserDto {
  id: string;
  loginId: string;
  name: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  phone: string | null;
  createdAt: Date;
}

export interface CreateUserServiceInput {
  loginId: string;
  name: string;
  role: Role;
  phone?: string | null | undefined;
}

export interface UpdateUserServiceInput {
  name?: string | undefined;
  role?: Role | undefined;
  phone?: string | null | undefined;
}

export interface ListUsersServiceInput {
  role?: Role | undefined;
  isActive?: boolean | undefined;
  q?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

function toSafeUser(user: User): SafeUserDto {
  return {
    id: user.id,
    loginId: user.loginId,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    phone: user.phone,
    createdAt: user.createdAt,
  };
}

function toUserAuditSnapshot(user: User): Prisma.InputJsonValue {
  return {
    id: user.id,
    loginId: user.loginId,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    phone: user.phone,
  };
}

/**
 * Generate a cryptographically random 12-character temporary password using
 * unambiguous characters for secure verbal or written handover.
 */
export function generateTemporaryPassword(): string {
  const bytes = randomBytes(TEMP_PASSWORD_LENGTH);
  let out = "";
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
    out += TEMP_PASSWORD_ALPHABET[bytes[i]! % TEMP_PASSWORD_ALPHABET.length];
  }
  return out;
}

/**
 * Create a new driver or admin account with a one-time temporary password (ADMIN only).
 * Sets mustChangePassword = true and writes USER_CREATED audit row.
 */
export async function createUserAccount(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: CreateUserServiceInput,
): Promise<{ user: SafeUserDto; temporaryPassword: string }> {
  requireAdmin(ctx);

  const normalizedLoginId = input.loginId.trim().toLowerCase();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          loginId: normalizedLoginId,
          name: input.name.trim(),
          role: input.role,
          passwordHash,
          isActive: true,
          mustChangePassword: true,
          phone: input.phone ?? null,
        },
      });

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "USER_CREATED",
        entityType: "User",
        entityId: user.id,
        after: toUserAuditSnapshot(user),
        requestId: ctx.requestId,
      });

      return user;
    });

    return {
      user: toSafeUser(created),
      temporaryPassword,
    };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError("VALIDATION_FAILED", "This login ID is already in use", {
        field: "loginId",
      });
    }
    throw err;
  }
}

/**
 * List users with optional role, active status, and search filters (ADMIN only).
 */
export async function listUsers(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListUsersServiceInput = {},
): Promise<{
  items: SafeUserDto[];
  meta: { page: number; pageSize: number; total: number };
}> {
  requireAdmin(ctx);

  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 20;

  const where: Prisma.UserWhereInput = {};
  if (input.role !== undefined) {
    where.role = input.role;
  }
  if (input.isActive !== undefined) {
    where.isActive = input.isActive;
  }
  if (input.q !== undefined && input.q.trim() !== "") {
    const term = input.q.trim();
    where.OR = [
      { loginId: { contains: term, mode: "insensitive" } },
      { name: { contains: term, mode: "insensitive" } },
      { phone: { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: users.map(toSafeUser),
    meta: { page, pageSize, total },
  };
}

/**
 * Update user name, role, or phone (ADMIN only). Audits before and after snapshots.
 */
export async function updateUserAccount(
  prisma: PrismaClient,
  ctx: ServiceContext,
  userId: string,
  input: UpdateUserServiceInput,
): Promise<SafeUserDto> {
  requireAdmin(ctx);

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new AppError("NOT_FOUND", "User not found");
    }

    const data: Prisma.UserUpdateInput = {};
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.role !== undefined) data.role = input.role;
    if (input.phone !== undefined) data.phone = input.phone;

    const saved = await tx.user.update({
      where: { id: userId },
      data,
    });

    await audit.record(tx, {
      actorId: ctx.user.id,
      action: "USER_UPDATED",
      entityType: "User",
      entityId: saved.id,
      before: toUserAuditSnapshot(existing),
      after: toUserAuditSnapshot(saved),
      requestId: ctx.requestId,
    });

    return saved;
  });

  return toSafeUser(updated);
}

/**
 * Reset a user's password to a new one-time temporary password (ADMIN only).
 * Sets mustChangePassword = true, revokes active sessions, and writes PASSWORD_RESET audit row.
 */
export async function resetUserPassword(
  prisma: PrismaClient,
  ctx: ServiceContext,
  userId: string,
): Promise<{ user: SafeUserDto; temporaryPassword: string }> {
  requireAdmin(ctx);

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new AppError("NOT_FOUND", "User not found");
    }

    const saved = await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        mustChangePassword: true,
      },
    });

    await tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });

    await audit.record(tx, {
      actorId: ctx.user.id,
      action: "PASSWORD_RESET",
      entityType: "User",
      entityId: saved.id,
      before: toUserAuditSnapshot(existing),
      after: toUserAuditSnapshot(saved),
      requestId: ctx.requestId,
    });

    return saved;
  });

  return {
    user: toSafeUser(updated),
    temporaryPassword,
  };
}

/**
 * Deactivate a user account (ADMIN only).
 * Blocked if the user has an ACTIVE trip. Revokes all active sessions and writes USER_DEACTIVATED audit row.
 */
export async function deactivateUserAccount(
  prisma: PrismaClient,
  ctx: ServiceContext,
  userId: string,
  seam: UserTripSeam = defaultUserTripSeam,
): Promise<SafeUserDto> {
  requireAdmin(ctx);

  if (userId === ctx.user.id) {
    throw new AppError("FORBIDDEN", "You cannot deactivate your own account");
  }

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new AppError("NOT_FOUND", "User not found");
    }

    if (await seam.hasActiveTripForDriver(tx, userId)) {
      throw new AppError(
        "DRIVER_HAS_ACTIVE_TRIP",
        "Cannot deactivate a driver while they have an active trip",
      );
    }

    const saved = await tx.user.update({
      where: { id: userId },
      data: { isActive: false },
    });

    await tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });

    await audit.record(tx, {
      actorId: ctx.user.id,
      action: "USER_DEACTIVATED",
      entityType: "User",
      entityId: saved.id,
      before: toUserAuditSnapshot(existing),
      after: toUserAuditSnapshot(saved),
      requestId: ctx.requestId,
    });

    return saved;
  });

  return toSafeUser(updated);
}
