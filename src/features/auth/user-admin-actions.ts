"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/server/auth/session";
import {
  createUserSchema,
  linkUserToPlayerSchema,
  linkUserToTeamCaptainSchema,
  resetUserPasswordSchema,
  updateUserSchema,
} from "./auth-schemas";
import {
  createUserInDb,
  linkUserToPlayerInDb,
  linkUserToTeamCaptainInDb,
  updateUserInDb,
  type CreatedOrUpdatedUserDTO,
} from "./user-admin-service";

export type UserAdminActionResult<T = CreatedOrUpdatedUserDTO> =
  | { ok: true; data: T }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "USERNAME_TAKEN"
        | "LINK_TARGET_NOT_FOUND";
      error: string;
    };

function revalidateUserAdminPaths(): void {
  revalidatePath("/admin/users");
  revalidatePath("/portal");
  revalidatePath("/admin");
}

export async function createUserAction(
  input: unknown,
): Promise<UserAdminActionResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados de usuário inválidos.",
    };
  }

  const result = await createUserInDb(parsed.data);
  if (!result.ok) return result;

  revalidateUserAdminPaths();
  return result;
}

export async function updateUserAction(
  input: unknown,
): Promise<UserAdminActionResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = updateUserSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error:
        parsed.error.issues[0]?.message ?? "Dados de atualização inválidos.",
    };
  }

  const result = await updateUserInDb(parsed.data);
  if (!result.ok) return result;

  revalidateUserAdminPaths();
  return result;
}

export async function resetUserPasswordAction(
  input: unknown,
): Promise<UserAdminActionResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = resetUserPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados de senha inválidos.",
    };
  }

  const result = await updateUserInDb({
    userId: parsed.data.userId,
    password: parsed.data.newPassword,
    mustChangePassword: parsed.data.mustChangePassword,
  });
  if (!result.ok) return result;

  revalidateUserAdminPaths();
  return result;
}

export async function linkUserToPlayerAction(
  input: unknown,
): Promise<UserAdminActionResult<{ linked: true }>> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = linkUserToPlayerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados de vínculo inválidos.",
    };
  }

  const result = await linkUserToPlayerInDb(parsed.data);
  if (!result.ok) return result;

  revalidateUserAdminPaths();
  return result;
}

export async function linkUserToTeamCaptainAction(
  input: unknown,
): Promise<UserAdminActionResult<{ linked: true }>> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = linkUserToTeamCaptainSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados de vínculo inválidos.",
    };
  }

  const result = await linkUserToTeamCaptainInDb(parsed.data);
  if (!result.ok) return result;

  revalidateUserAdminPaths();
  return result;
}
