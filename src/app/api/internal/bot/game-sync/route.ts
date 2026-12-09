import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/server/db/client";
import { wakeBot } from "@/server/realtime/bot-signals";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import {
  buildMatchGameUpdatedEventInTx,
  buildMatchUpdatedEventInTx,
  GameVersionConflictError,
  syncGameFromBotInTx,
} from "@/features/match/match-result-core";
import type { TournamentLiveEvent } from "@/types/realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Spec 09 §6.1 — notificação do bot de sala. Idempotente: recalcula a série a
 * partir de `match_games`; chamar N vezes produz o mesmo estado (só eventos extras).
 */
const gameSyncPayloadSchema = z.object({
  gameId: z.string().min(1),
  reason: z.enum([
    "STATE_CHANGED",
    "MEMBERS_CHANGED",
    "RESULT",
    "WALKOVER",
    "NO_SHOW",
    "STATS",
  ]),
  version: z.number().int().min(0),
});

function isAuthorized(request: Request): boolean {
  const expected = process.env.BOT_INTERNAL_TOKEN?.trim();
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match?.[1]) return false;
  const a = crypto.createHash("sha256").update(match[1]).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = gameSyncPayloadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payload", issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const { gameId } = parsed.data;

  let tournamentId = "";
  let slug = "";
  let wake = false;
  const events: TournamentLiveEvent[] = [];

  const runSync = () => db.transaction(async (tx) => {
    const now = Date.now();
    const core = await syncGameFromBotInTx(tx, gameId, now);
    if (!core.ok) {
      if (core.tournament) {
        tournamentId = core.tournament.id;
        const conflictEvent = await buildMatchGameUpdatedEventInTx(
          tx,
          core.tournament.id,
          core.matchId ?? "",
          gameId,
          now,
        );
        if (conflictEvent) events.push(conflictEvent);
      }
      return core;
    }
    tournamentId = core.tournament.id;
    slug = core.tournament.slug;
    wake = core.wakeBot;

    if (core.seriesChanged && core.updatedMatches.length > 0) {
      events.push(
        await buildMatchUpdatedEventInTx(
          tx,
          core.tournament.id,
          core.updatedMatches,
          core.tournamentStatus,
          now,
        ),
      );
    }
    const gameEvent = await buildMatchGameUpdatedEventInTx(
      tx,
      core.tournament.id,
      core.matchId,
      gameId,
      now,
    );
    if (gameEvent) events.push(gameEvent);
    return core;
  });

  let outcome: Awaited<ReturnType<typeof runSync>>;
  try {
    outcome = await runSync();
  } catch (error) {
    if (error instanceof GameVersionConflictError) {
      // Linha alterada entre a leitura e a escrita: transação desfeita; o
      // bot reenvia o sync (idempotente).
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: 409 },
      );
    }
    throw error;
  }

  if (!outcome.ok) {
    if (outcome.code === "NOT_FOUND") {
      return NextResponse.json(
        { ok: false, code: outcome.code, error: outcome.error },
        { status: 404 },
      );
    }
    // CASCADE_CONFLICT (ou outro conflito de domínio): o admin resolve; o
    // marcador `status_reason` no jogo foi gravado na transação.
    for (const event of events) {
      await publishTournamentEvent(tournamentId, event);
    }
    if (outcome.tournament) revalidateTournamentPaths(outcome.tournament.slug);
    return NextResponse.json(
      {
        ok: false,
        code:
          outcome.code === "CASCADE_CONFIRMATION_REQUIRED"
            ? "CASCADE_CONFLICT"
            : outcome.code,
        error: outcome.error,
      },
      { status: 409 },
    );
  }

  for (const event of events) {
    await publishTournamentEvent(tournamentId, event);
  }
  revalidateTournamentPaths(slug);
  if (wake) await wakeBot();

  return NextResponse.json(
    {
      ok: true,
      seriesApplied: outcome.seriesApplied,
      ...(outcome.nextGameId ? { nextGameId: outcome.nextGameId } : {}),
    },
    { status: 200 },
  );
}

function revalidateTournamentPaths(slug: string): void {
  revalidatePath("/");
  revalidatePath(`/t/${slug}`);
  revalidatePath(`/t/${slug}/bracket`);
  revalidatePath(`/admin/t/${slug}`);
  revalidatePath("/portal");
}
