import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth/session";
import { updateUserSchema } from "@/features/auth/auth-schemas";
import { updateUserInDb } from "@/features/auth/user-admin-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const auth = await requireAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, code: auth.code },
      { status: auth.code === "UNAUTHORIZED" ? 401 : 403 },
    );
  }

  const { userId } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição JSON inválido." },
      { status: 400 },
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Dados de atualização inválidos." },
      { status: 400 },
    );
  }

  const parsed = updateUserSchema.safeParse({
    ...(body as Record<string, unknown>),
    userId,
  });
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Dados de atualização inválidos.",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  const result = await updateUserInDb(parsed.data);
  if (!result.ok) {
    const status =
      result.code === "NOT_FOUND" || result.code === "LINK_TARGET_NOT_FOUND"
        ? 404
        : 400;
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status },
    );
  }

  revalidatePath("/admin/users");
  revalidatePath("/portal");
  return NextResponse.json({ user: result.data }, { status: 200 });
}
