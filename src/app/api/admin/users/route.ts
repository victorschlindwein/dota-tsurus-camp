import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth/session";
import { listAdminUsersData } from "@/features/auth/auth-queries";
import { createUserSchema } from "@/features/auth/auth-schemas";
import { createUserInDb } from "@/features/auth/user-admin-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, code: auth.code },
      { status: auth.code === "UNAUTHORIZED" ? 401 : 403 },
    );
  }

  const data = await listAdminUsersData();
  return NextResponse.json(data, { status: 200 });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, code: auth.code },
      { status: auth.code === "UNAUTHORIZED" ? 401 : 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição JSON inválido." },
      { status: 400 },
    );
  }

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Dados de usuário inválidos.",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  const result = await createUserInDb(parsed.data);
  if (!result.ok) {
    const status =
      result.code === "USERNAME_TAKEN"
        ? 409
        : result.code === "LINK_TARGET_NOT_FOUND"
          ? 404
          : 400;
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status },
    );
  }

  revalidatePath("/admin/users");
  return NextResponse.json({ user: result.data }, { status: 201 });
}
