"use server";

import { revalidatePath } from "next/cache";
import { revokeSession } from "@/server/auth/session";
import { loginSchema } from "./auth-schemas";
import {
  authenticateUserCredentials,
  type PublicAuthenticatedUser,
} from "./user-admin-service";

export type LoginActionResult =
  | { ok: true; user: PublicAuthenticatedUser }
  | {
      ok: false;
      code: "VALIDATION_ERROR" | "INVALID_CREDENTIALS";
      error: string;
    };

export async function loginAction(
  inputOrPrevState: unknown,
  maybeFormData?: FormData,
): Promise<LoginActionResult> {
  let rawInput: unknown = inputOrPrevState;

  if (maybeFormData instanceof FormData) {
    rawInput = {
      username: maybeFormData.get("username") ?? "",
      password: maybeFormData.get("password") ?? "",
    };
  } else if (inputOrPrevState instanceof FormData) {
    rawInput = {
      username: inputOrPrevState.get("username") ?? "",
      password: inputOrPrevState.get("password") ?? "",
    };
  }

  const parsed = loginSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Usuário ou senha inválidos.",
    };
  }

  const result = await authenticateUserCredentials(parsed.data);
  if (!result.ok) {
    return result;
  }

  revalidatePath("/");
  revalidatePath("/portal");
  revalidatePath("/admin");
  return { ok: true, user: result.user };
}

export async function logoutAction(): Promise<{ ok: true }> {
  await revokeSession();
  revalidatePath("/");
  revalidatePath("/login");
  revalidatePath("/portal");
  revalidatePath("/admin");
  return { ok: true };
}
