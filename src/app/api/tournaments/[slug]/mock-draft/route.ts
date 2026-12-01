import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db/client";
import {
  draftSessions,
  draftSimulationPicks,
  draftSimulations,
  players,
  teams,
  tournaments,
} from "@/server/db/schema";
import { getCurrentSession, requireAuth } from "@/server/auth/session";
import { getTournamentMockDraftState } from "@/features/mock-draft/mock-draft-queries";
import {
  canSaveMockDraft,
  saveMockDraftSchema,
  validateMockDraftSubmission,
  type MockDraftSimulationDTO,
} from "@/features/mock-draft/mock-draft-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;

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

  const session = await getCurrentSession();
  const state = await getTournamentMockDraftState(
    tournament.id,
    session?.userId,
  );

  if (!state) {
    return NextResponse.json(
      { ok: false, error: "Campeonato não encontrado." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { ok: true, ...state },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

type PostMockDraftOutcome =
  | {
      ok: true;
      simulation: MockDraftSimulationDTO;
    }
  | {
      ok: false;
      status: 400 | 404 | 409;
      code?: string;
      error: string;
    };

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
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

  const parsed = saveMockDraftSchema.safeParse(body);
  if (!parsed.success) {
    const firstError =
      parsed.error.issues[0]?.message ?? "Dados da simulação inválidos.";
    return NextResponse.json(
      { ok: false, error: firstError },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const { slug } = await context.params;

  const outcome = await db.transaction(
    async (tx): Promise<PostMockDraftOutcome> => {
      const [tournament] = await tx
        .select({
          id: tournaments.id,
          status: tournaments.status,
        })
        .from(tournaments)
        .where(eq(tournaments.slug, slug))
        .for("update")
        .limit(1);

      if (!tournament) {
        return {
          ok: false,
          status: 404,
          error: "Campeonato não encontrado.",
        };
      }

      const [draftSession] = await tx
        .select({
          id: draftSessions.id,
          state: draftSessions.state,
        })
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, tournament.id))
        .for("update")
        .limit(1);

      const eligibility = canSaveMockDraft(
        tournament.status,
        draftSession?.state ?? null,
      );
      if (!eligibility.ok) {
        return {
          ok: false,
          status: 409,
          code: eligibility.code,
          error: eligibility.error,
        };
      }

      const teamRows = await tx
        .select({
          id: teams.id,
          draftOrder: teams.draftOrder,
        })
        .from(teams)
        .where(eq(teams.tournamentId, tournament.id));

      const playerRows = await tx
        .select({
          id: players.id,
          isCaptain: players.isCaptain,
          status: players.status,
          teamId: players.teamId,
        })
        .from(players)
        .where(eq(players.tournamentId, tournament.id));

      const validation = validateMockDraftSubmission({
        picks: parsed.data.picks,
        teams: teamRows,
        poolPlayers: playerRows,
      });

      if (!validation.ok) {
        return {
          ok: false,
          status: 400,
          code: validation.code,
          error: validation.error,
        };
      }

      const now = new Date();
      const [savedSimulation] = await tx
        .insert(draftSimulations)
        .values({
          tournamentId: tournament.id,
          userId: auth.session.userId,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [draftSimulations.tournamentId, draftSimulations.userId],
          set: {
            createdAt: now,
          },
        })
        .returning();

      if (!savedSimulation) {
        throw new Error("Failed to persist draft simulation.");
      }

      await tx
        .delete(draftSimulationPicks)
        .where(eq(draftSimulationPicks.simulationId, savedSimulation.id));

      const insertedPicks = await tx
        .insert(draftSimulationPicks)
        .values(
          validation.normalizedPicks.map((pick) => ({
            simulationId: savedSimulation.id,
            pickOrder: pick.pickOrder,
            teamId: pick.teamId,
            playerId: pick.playerId,
          })),
        )
        .returning();

      insertedPicks.sort((a, b) => a.pickOrder - b.pickOrder);

      return {
        ok: true,
        simulation: {
          id: savedSimulation.id,
          tournamentId: savedSimulation.tournamentId,
          userId: savedSimulation.userId,
          createdAt: savedSimulation.createdAt.getTime(),
          picks: insertedPicks.map((pick) => ({
            id: pick.id,
            pickOrder: pick.pickOrder,
            teamId: pick.teamId,
            playerId: pick.playerId,
          })),
        },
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
    { ok: true, simulation: outcome.simulation },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
