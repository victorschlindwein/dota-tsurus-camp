import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  isSteamSyncStale,
  parseSteamIdentifier,
} from "@/features/steam/steam-utils";
import { requireAuth } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import {
  resolveAndFetchSteamProfile,
  SteamServiceError,
  type SteamProfileResult,
} from "@/server/steam/steam-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const steamProfileBodySchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Informe um SteamID64, AccountID ou URL do perfil Steam.")
    .max(300, "O identificador Steam é muito longo.")
    .optional(),
  forceRefresh: z.boolean().optional(),
});

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = error as { code?: unknown; cause?: unknown };
  if (record.code === "23505") {
    return true;
  }

  if (record.cause && typeof record.cause === "object") {
    return (record.cause as { code?: unknown }).code === "23505";
  }

  return false;
}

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

  const parsed = steamProfileBodySchema.safeParse(body);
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

  const [currentUser] = await db
    .select({
      steamId64: users.steamId64,
      steamPersonaName: users.steamPersonaName,
      steamAvatarUrl: users.steamAvatarUrl,
      dotaRankTier: users.dotaRankTier,
      steamSyncedAt: users.steamSyncedAt,
    })
    .from(users)
    .where(eq(users.id, auth.session.userId))
    .limit(1);

  if (!currentUser) {
    return NextResponse.json(
      { ok: false, error: "Sessão inválida ou usuário não encontrado." },
      { status: 401 },
    );
  }

  const targetIdentifier = parsed.data.identifier ?? currentUser.steamId64;
  if (!targetIdentifier) {
    return NextResponse.json(
      {
        ok: false,
        error: "Informe um SteamID64, AccountID ou URL do perfil Steam.",
      },
      { status: 400 },
    );
  }

  if (
    !parsed.data.forceRefresh &&
    currentUser.steamId64 &&
    !isSteamSyncStale(currentUser.steamSyncedAt)
  ) {
    const directParse = parsed.data.identifier
      ? parseSteamIdentifier(parsed.data.identifier)
      : null;
    const matchesCurrentSteamId =
      !parsed.data.identifier ||
      (directParse !== null &&
        directParse.ok &&
        directParse.parsed.kind !== "vanity" &&
        directParse.parsed.steamId64 === currentUser.steamId64);

    if (matchesCurrentSteamId) {
      return NextResponse.json(
        {
          ok: true,
          cached: true,
          profile: {
            steamId64: currentUser.steamId64,
            steamPersonaName: currentUser.steamPersonaName ?? null,
            steamAvatarUrl: currentUser.steamAvatarUrl ?? null,
            dotaRankTier: currentUser.dotaRankTier ?? null,
            steamSyncedAt: currentUser.steamSyncedAt
              ? currentUser.steamSyncedAt.getTime()
              : null,
          },
        },
        { status: 200 },
      );
    }
  }

  let profile: SteamProfileResult;
  try {
    profile = await resolveAndFetchSteamProfile(targetIdentifier);
  } catch (error) {
    if (error instanceof SteamServiceError) {
      const status = error.code === "UPSTREAM_UNAVAILABLE" ? 502 : 400;
      return NextResponse.json({ ok: false, error: error.message }, { status });
    }

    return NextResponse.json(
      {
        ok: false,
        error: "Não foi possível consultar o perfil Steam no momento.",
      },
      { status: 502 },
    );
  }

  const [conflictUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.steamId64, profile.steamId64),
        ne(users.id, auth.session.userId),
      ),
    )
    .limit(1);

  if (conflictUser) {
    return NextResponse.json(
      {
        ok: false,
        error: "Esta conta Steam já está vinculada a outro usuário.",
      },
      { status: 409 },
    );
  }

  const syncedAt = new Date();
  const now = Date.now();

  try {
    await db
      .update(users)
      .set({
        steamId64: profile.steamId64,
        steamPersonaName: profile.steamPersonaName,
        steamAvatarUrl: profile.steamAvatarUrl,
        dotaRankTier: profile.dotaRankTier,
        steamSyncedAt: syncedAt,
        updatedAt: now,
      })
      .where(eq(users.id, auth.session.userId));
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Esta conta Steam já está vinculada a outro usuário.",
        },
        { status: 409 },
      );
    }
    throw error;
  }

  revalidatePath("/", "layout");
  revalidatePath("/portal");

  return NextResponse.json(
    {
      ok: true,
      cached: false,
      profile: {
        steamId64: profile.steamId64,
        steamPersonaName: profile.steamPersonaName,
        steamAvatarUrl: profile.steamAvatarUrl,
        dotaRankTier: profile.dotaRankTier,
        steamSyncedAt: syncedAt.getTime(),
      },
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

  await db
    .update(users)
    .set({
      steamId64: null,
      steamPersonaName: null,
      steamAvatarUrl: null,
      dotaRankTier: null,
      steamSyncedAt: null,
      updatedAt: Date.now(),
    })
    .where(eq(users.id, auth.session.userId));

  revalidatePath("/", "layout");
  revalidatePath("/portal");

  return NextResponse.json({ ok: true }, { status: 200 });
}
