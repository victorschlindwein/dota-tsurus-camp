import { NextResponse } from "next/server";
import { steamSyncBodySchema } from "@/features/steam/player-steam-sync-core";
import { requireAuth } from "@/server/auth/session";
import {
  syncSteamForAuthenticatedUser,
  unlinkSteamForAuthenticatedUser,
} from "@/server/steam/player-steam-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.code === "UNAUTHORIZED" ? 401 : 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Corpo da requisição JSON inválido." },
      { status: 400 },
    );
  }

  const parsed = steamSyncBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error:
          parsed.error.issues[0]?.message ??
          "Informe um SteamID64, AccountID ou URL do perfil Steam.",
      },
      { status: 400 },
    );
  }

  const result = await syncSteamForAuthenticatedUser(
    auth.session.userId,
    parsed.data,
  );

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code, error: result.error },
      { status: result.status },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      cached: result.cached,
      profile: result.profile,
      syncedPlayerIds: result.syncedPlayerIds,
    },
    { status: 200 },
  );
}

export async function DELETE() {
  const auth = await requireAuth();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.code === "UNAUTHORIZED" ? 401 : 403 },
    );
  }

  const result = await unlinkSteamForAuthenticatedUser(auth.session.userId);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code, error: result.error },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
