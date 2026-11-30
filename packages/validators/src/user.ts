import { z } from "zod";

export const userRoleSchema = z.enum(["ADMIN", "DRIVER"]);

const optionalPhone = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val): string | null | undefined => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed === "" ? null : trimmed;
  });

export const createUserSchema = z.object({
  loginId: z
    .string()
    .trim()
    .min(2, "Enter a login ID (at least 2 characters)")
    .transform((v) => v.toLowerCase()),
  name: z.string().trim().min(1, "Enter the full name"),
  role: userRoleSchema.default("DRIVER"),
  phone: optionalPhone,
});

export type CreateUserInput = z.input<typeof createUserSchema>;
export type ParsedCreateUserInput = z.output<typeof createUserSchema>;

export const updateUserSchema = z.object({
  name: z.string().trim().min(1, "Enter the full name").optional(),
  role: userRoleSchema.optional(),
  phone: optionalPhone,
});

export type UpdateUserInput = z.input<typeof updateUserSchema>;
export type ParsedUpdateUserInput = z.output<typeof updateUserSchema>;

export const listUsersQuerySchema = z.object({
  role: userRoleSchema.optional(),
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  q: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListUsersQuery = z.output<typeof listUsersQuerySchema>;
