import { NextResponse } from "next/server";
import {
  handleAdminPlayerSteamDelete,
  handleAdminPlayerSteamPost,
} from "@/features/steam/player-steam-sync-core";
import { getCurrentSession, requireAdmin } from "@/server/auth/session";
import {
  syncSteamForAdminPlayer,
  unlinkSteamForAdminPlayer,
} from "@/server/steam/player-steam-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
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

  const result = await handleAdminPlayerSteamPost(playerId, body, {
    getSession: async () => auth.session,
    syncSteamForAdminPlayer,
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ playerId: string }> },
) {
  const { playerId } = await context.params;

  const result = await handleAdminPlayerSteamDelete(playerId, {
    getSession: getCurrentSession,
    unlinkSteamForAdminPlayer,
  });

  return NextResponse.json(result.body, { status: result.status });
}
