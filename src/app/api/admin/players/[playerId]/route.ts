import { NextResponse } from "next/server";
import { adminPlayerUpdateSchema } from "@/features/steam/player-steam-sync-core";
import { requireAdmin } from "@/server/auth/session";
import { updateAdminPlayerDetails } from "@/server/steam/player-steam-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ playerId: string }> },
) {
  const auth = await requireAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, code: auth.code, error: auth.error },
      { status: auth.code === "UNAUTHORIZED" ? 401 : 403 },
    );
  }

  const { playerId } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION_ERROR",
        error: "Corpo da requisição JSON inválido.",
      },
      { status: 400 },
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION_ERROR",
        error: "Dados de atualização inválidos.",
      },
      { status: 400 },
    );
  }

  const parsed = adminPlayerUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION_ERROR",
        error:
          parsed.error.issues[0]?.message ??
          "Dados de atualização do jogador inválidos.",
      },
      { status: 400 },
    );
  }

  const result = await updateAdminPlayerDetails(playerId, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code, error: result.error },
      { status: result.status },
    );
  }

  return NextResponse.json(
    { ok: true, player: result.player },
    { status: 200 },
  );
}
