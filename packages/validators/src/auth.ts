import { z } from "zod";

const clientEnum = z
  .enum(["web", "mobile", "WEB", "MOBILE"])
  .default("web")
  .transform((val): "WEB" | "MOBILE" => (val.toUpperCase() === "MOBILE" ? "MOBILE" : "WEB"));

export const loginSchema = z.object({
  loginId: z.string().trim().min(1, "Enter your login ID"),
  password: z.string().min(1, "Enter your password"),
  client: clientEnum,
});

export type LoginInput = z.input<typeof loginSchema>;
export type ParsedLoginInput = z.output<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
