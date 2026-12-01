import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, type DbExecutor } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  draftSimulationPicks,
  draftSimulations,
  teams,
  tournaments,
  users,
} from "@/server/db/schema";
import { TOTAL_DRAFT_ROUNDS } from "@/features/draft/draft-engine";
import {
  canSaveMockDraft,
  computeSimulationScoreAndRank,
  type MockDraftRankingResponseDTO,
  type MockDraftSimulationDTO,
  type MockDraftStateDTO,
} from "./mock-draft-utils";

/**
 * Loads the current mock draft availability state, total simulation count,
 * and (when authenticated) the viewer's saved simulation and picks for a tournament.
 */
export async function getTournamentMockDraftState(
  tournamentId: string,
  viewerUserId?: string | null,
  executor: DbExecutor = db,
): Promise<MockDraftStateDTO | null> {
  const [tournamentRow] = await executor
    .select({
      id: tournaments.id,
      status: tournaments.status,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .limit(1);

  if (!tournamentRow) {
    return null;
  }

  const [draftSessionRow] = await executor
    .select({
      state: draftSessions.state,
    })
    .from(draftSessions)
    .where(eq(draftSessions.tournamentId, tournamentId))
    .limit(1);

  const draftState = draftSessionRow?.state ?? null;
  const eligibility = canSaveMockDraft(tournamentRow.status, draftState);

  const [countRow] = await executor
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(draftSimulations)
    .where(eq(draftSimulations.tournamentId, tournamentId));

  let userSimulation: MockDraftSimulationDTO | null = null;
  if (viewerUserId) {
    const [simRow] = await executor
      .select({
        id: draftSimulations.id,
        tournamentId: draftSimulations.tournamentId,
        userId: draftSimulations.userId,
        createdAt: draftSimulations.createdAt,
      })
      .from(draftSimulations)
      .where(
        and(
          eq(draftSimulations.tournamentId, tournamentId),
          eq(draftSimulations.userId, viewerUserId),
        ),
      )
      .limit(1);

    if (simRow) {
      const pickRows = await executor
        .select({
          id: draftSimulationPicks.id,
          pickOrder: draftSimulationPicks.pickOrder,
          teamId: draftSimulationPicks.teamId,
          playerId: draftSimulationPicks.playerId,
        })
        .from(draftSimulationPicks)
        .where(eq(draftSimulationPicks.simulationId, simRow.id))
        .orderBy(asc(draftSimulationPicks.pickOrder));

      userSimulation = {
        id: simRow.id,
        tournamentId: simRow.tournamentId,
        userId: simRow.userId,
        createdAt: simRow.createdAt.getTime(),
        picks: pickRows.map((pick) => ({
          id: pick.id,
          pickOrder: pick.pickOrder,
          teamId: pick.teamId,
          playerId: pick.playerId,
        })),
      };
    }
  }

  return {
    canSave: eligibility.ok,
    lockReason: eligibility.ok ? null : eligibility.error,
    draftState,
    userSimulation,
    totalSimulations: Number(countRow?.total ?? 0),
  };
}

/**
 * Computes the mock draft accuracy leaderboard for a tournament by comparing
 * saved `draft_simulation_picks` against official `draft_picks`.
 */
export async function getTournamentMockDraftRanking(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<MockDraftRankingResponseDTO> {
  const [teamCountRow] = await executor
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(teams)
    .where(eq(teams.tournamentId, tournamentId));

  const officialDraftPicks = await executor
    .select({
      pickIndex: draftPicks.pickIndex,
      teamId: draftPicks.teamId,
      playerId: draftPicks.playerId,
    })
    .from(draftPicks)
    .where(eq(draftPicks.tournamentId, tournamentId));

  const simulationRows = await executor
    .select({
      id: draftSimulations.id,
      userId: draftSimulations.userId,
      displayName: users.displayName,
      username: users.username,
      role: users.role,
      createdAt: draftSimulations.createdAt,
    })
    .from(draftSimulations)
    .innerJoin(users, eq(draftSimulations.userId, users.id))
    .where(eq(draftSimulations.tournamentId, tournamentId));

  const simPickRows =
    simulationRows.length > 0
      ? await executor
          .select({
            simulationId: draftSimulationPicks.simulationId,
            pickOrder: draftSimulationPicks.pickOrder,
            teamId: draftSimulationPicks.teamId,
            playerId: draftSimulationPicks.playerId,
          })
          .from(draftSimulationPicks)
          .innerJoin(
            draftSimulations,
            eq(draftSimulationPicks.simulationId, draftSimulations.id),
          )
          .where(eq(draftSimulations.tournamentId, tournamentId))
      : [];

  const ranking = computeSimulationScoreAndRank({
    simulations: simulationRows,
    simulationPicks: simPickRows,
    officialDraftPicks,
  });

  const totalExpectedPicks =
    Number(teamCountRow?.total ?? 0) * TOTAL_DRAFT_ROUNDS;

  return {
    totalOfficialPicks: officialDraftPicks.length,
    totalExpectedPicks,
    ranking,
  };
}
