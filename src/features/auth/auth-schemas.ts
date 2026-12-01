import { z } from "zod";

export const USER_ROLES = ["ADMIN", "CAPTAIN", "MEMBER"] as const;
export const userRoleSchema = z.enum(USER_ROLES);

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export const usernameSchema = z
  .string()
  .trim()
  .transform((value) => normalizeUsername(value))
  .pipe(
    z
      .string()
      .min(3, "Username deve ter pelo menos 3 caracteres.")
      .max(40, "Username deve ter no máximo 40 caracteres.")
      .regex(
        /^[a-z0-9._-]+$/,
        "Username pode conter apenas letras minúsculas, números, '.', '_' e '-'.",
      ),
  );

export const passwordSchema = z
  .string()
  .min(6, "A senha deve ter pelo menos 6 caracteres.")
  .max(128, "A senha deve ter no máximo 128 caracteres.");

export const loginSchema = z.object({
  username: z
    .string()
    .trim()
    .transform((value) => normalizeUsername(value))
    .pipe(z.string().min(1, "Informe o usuário.")),
  password: z.string().min(1, "Informe a senha."),
});

export const createUserSchema = z.object({
  username: usernameSchema,
  displayName: z
    .string()
    .trim()
    .min(2, "Nome de exibição deve ter pelo menos 2 caracteres.")
    .max(60, "Nome de exibição deve ter no máximo 60 caracteres."),
  password: passwordSchema,
  role: userRoleSchema.default("MEMBER"),
  mustChangePassword: z.boolean().optional().default(false),
  teamId: z.string().min(1).nullable().optional(),
  playerId: z.string().min(1).nullable().optional(),
});

export const updateUserSchema = z.object({
  userId: z.string().min(1),
  displayName: z
    .string()
    .trim()
    .min(2, "Nome de exibição deve ter pelo menos 2 caracteres.")
    .max(60, "Nome de exibição deve ter no máximo 60 caracteres.")
    .optional(),
  role: userRoleSchema.optional(),
  isActive: z.boolean().optional(),
  mustChangePassword: z.boolean().optional(),
  password: passwordSchema.optional(),
  tournamentId: z.string().min(1).optional(),
  teamId: z.string().min(1).nullable().optional(),
  playerId: z.string().min(1).nullable().optional(),
});

export const resetUserPasswordSchema = z.object({
  userId: z.string().min(1),
  newPassword: passwordSchema,
  mustChangePassword: z.boolean().optional().default(false),
});

export const linkUserToPlayerSchema = z.object({
  userId: z.string().min(1),
  tournamentId: z.string().min(1),
  playerId: z.string().min(1).nullable(),
});

export const linkUserToTeamCaptainSchema = z.object({
  userId: z.string().min(1),
  tournamentId: z.string().min(1),
  teamId: z.string().min(1).nullable(),
});
