import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db/client";
import { matchPredictions, matches, tournaments } from "@/server/db/schema";
import { requireAuth } from "@/server/auth/session";
import { getMatchPredictionSummary } from "@/features/predictions/prediction-queries";
import {
  canPredictMatch,
  isPredictedTeamInMatch,
  predictMatchSchema,
  type MatchPredictionSummaryDTO,
} from "@/features/predictions/prediction-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

type PredictTxOutcome =
  | {
      ok: true;
      prediction: {
        id: number;
        tournamentId: string;
        matchId: string;
        userId: string;
        predictedWinnerTeamId: string;
        createdAt: number;
      };
      summary: MatchPredictionSummaryDTO;
    }
  | {
      ok: false;
      status: 400 | 404 | 409;
      code?: string;
      error: string;
    };

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string; matchId: string }> },
) {
  const auth = await requireAuth();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      {
        status: auth.code === "UNAUTHORIZED" ? 401 : 403,
        headers: NO_STORE_HEADERS,
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Corpo da requisição JSON inválido." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = predictMatchSchema.safeParse(body);
  if (!parsed.success) {
    const firstError =
      parsed.error.issues[0]?.message ?? "Dados do palpite inválidos.";
    return NextResponse.json(
      { ok: false, error: firstError },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const { slug, matchId } = await context.params;
  const [tournament] = await db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .limit(1);

  if (!tournament) {
    return NextResponse.json(
      { ok: false, error: "Campeonato não encontrado." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  const outcome = await db.transaction(
    async (tx): Promise<PredictTxOutcome> => {
      const [matchRow] = await tx
        .select({
          id: matches.id,
          teamAId: matches.teamAId,
          teamBId: matches.teamBId,
          status: matches.status,
          winnerTeamId: matches.winnerTeamId,
        })
        .from(matches)
        .where(
          and(eq(matches.id, matchId), eq(matches.tournamentId, tournament.id)),
        )
        .for("update")
        .limit(1);

      if (!matchRow) {
        return {
          ok: false,
          status: 404,
          error: "Partida não encontrada.",
        };
      }

      const eligibility = canPredictMatch(matchRow);
      if (!eligibility.ok) {
        return {
          ok: false,
          status: 409,
          code: eligibility.code,
          error: eligibility.error,
        };
      }

      if (
        !isPredictedTeamInMatch(matchRow, parsed.data.predictedWinnerTeamId)
      ) {
        return {
          ok: false,
          status: 400,
          code: "INVALID_PREDICTED_TEAM",
          error: "O time selecionado não participa desta partida.",
        };
      }

      const now = new Date();
      const [saved] = await tx
        .insert(matchPredictions)
        .values({
          tournamentId: tournament.id,
          matchId: matchRow.id,
          userId: auth.session.userId,
          predictedWinnerTeamId: parsed.data.predictedWinnerTeamId,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [matchPredictions.matchId, matchPredictions.userId],
          set: {
            predictedWinnerTeamId: parsed.data.predictedWinnerTeamId,
            createdAt: now,
          },
        })
        .returning();

      if (!saved) {
        throw new Error("Failed to persist match prediction.");
      }

      const summary = await getMatchPredictionSummary(
        tournament.id,
        matchRow.id,
        auth.session.userId,
        tx,
      );

      if (!summary) {
        throw new Error("Failed to build match prediction summary.");
      }

      return {
        ok: true,
        prediction: {
          id: saved.id,
          tournamentId: saved.tournamentId,
          matchId: saved.matchId,
          userId: saved.userId,
          predictedWinnerTeamId: saved.predictedWinnerTeamId,
          createdAt: saved.createdAt.getTime(),
        },
        summary,
      };
    },
  );

  if (!outcome.ok) {
    return NextResponse.json(
      {
        ok: false,
        ...(outcome.code ? { code: outcome.code } : {}),
        error: outcome.error,
      },
      { status: outcome.status, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      prediction: outcome.prediction,
      summary: outcome.summary,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
