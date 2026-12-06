import "server-only";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db, type DbExecutor } from "@/server/db/client";
import { matchPredictions, matches, users } from "@/server/db/schema";
import {
  computeMatchVoteBreakdown,
  rankPredictionLeaderboard,
  type MatchPredictionSummaryDTO,
  type MatchVoteRecord,
  type PredictionLeaderboardRowDTO,
} from "./prediction-utils";

function toEpochMs(
  value: Date | string | number | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Computes the prediction summary for a single match in a tournament.
 */
export async function getMatchPredictionSummary(
  tournamentId: string,
  matchId: string,
  viewerUserId?: string | null,
  executor: DbExecutor = db,
): Promise<MatchPredictionSummaryDTO | null> {
  const [matchRow] = await executor
    .select({
      id: matches.id,
      teamAId: matches.teamAId,
      teamBId: matches.teamBId,
    })
    .from(matches)
    .where(and(eq(matches.id, matchId), eq(matches.tournamentId, tournamentId)))
    .limit(1);

  if (!matchRow) {
    return null;
  }

  const voteRows = await executor
    .select({
      userId: matchPredictions.userId,
      displayName: users.displayName,
      predictedWinnerTeamId: matchPredictions.predictedWinnerTeamId,
      createdAt: matchPredictions.createdAt,
    })
    .from(matchPredictions)
    .innerJoin(users, eq(matchPredictions.userId, users.id))
    .where(
      and(
        eq(matchPredictions.tournamentId, tournamentId),
        eq(matchPredictions.matchId, matchId),
      ),
    );

  return computeMatchVoteBreakdown({
    matchId: matchRow.id,
    teamAId: matchRow.teamAId,
    teamBId: matchRow.teamBId,
    votes: voteRows,
    viewerUserId,
  });
}

/**
 * Returns prediction breakdowns indexed by `matchId` for all matches in a tournament.
 */
export async function getTournamentMatchPredictions(
  tournamentId: string,
  viewerUserId?: string | null,
  executor: DbExecutor = db,
): Promise<Record<string, MatchPredictionSummaryDTO>> {
  const matchRows = await executor
    .select({
      id: matches.id,
      teamAId: matches.teamAId,
      teamBId: matches.teamBId,
    })
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId));

  const voteRows = await executor
    .select({
      matchId: matchPredictions.matchId,
      userId: matchPredictions.userId,
      displayName: users.displayName,
      predictedWinnerTeamId: matchPredictions.predictedWinnerTeamId,
      createdAt: matchPredictions.createdAt,
    })
    .from(matchPredictions)
    .innerJoin(users, eq(matchPredictions.userId, users.id))
    .where(eq(matchPredictions.tournamentId, tournamentId));

  const votesByMatch = new Map<string, MatchVoteRecord[]>();
  for (const row of voteRows) {
    const existing = votesByMatch.get(row.matchId);
    const vote: MatchVoteRecord = {
      userId: row.userId,
      displayName: row.displayName,
      predictedWinnerTeamId: row.predictedWinnerTeamId,
      createdAt: row.createdAt,
    };
    if (existing) {
      existing.push(vote);
    } else {
      votesByMatch.set(row.matchId, [vote]);
    }
  }

  const predictionsByMatch: Record<string, MatchPredictionSummaryDTO> = {};
  for (const matchRow of matchRows) {
    predictionsByMatch[matchRow.id] = computeMatchVoteBreakdown({
      matchId: matchRow.id,
      teamAId: matchRow.teamAId,
      teamBId: matchRow.teamBId,
      votes: votesByMatch.get(matchRow.id) ?? [],
      viewerUserId,
    });
  }

  return predictionsByMatch;
}

/**
 * Aggregates user prediction accuracy across finished matches (`winnerTeamId IS NOT NULL`)
 * and returns a tie-aware ranked leaderboard.
 */
export async function getTournamentPredictionRanking(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<PredictionLeaderboardRowDTO[]> {
  const correctCountExpr = sql<number>`coalesce(sum(case when ${matchPredictions.predictedWinnerTeamId} = ${matches.winnerTeamId} then 1 else 0 end), 0)::int`;
  const lastCorrectVoteExpr = sql<
    Date | string | null
  >`max(case when ${matchPredictions.predictedWinnerTeamId} = ${matches.winnerTeamId} then ${matchPredictions.createdAt} else null end)`;

  const rows = await executor
    .select({
      userId: users.id,
      displayName: users.displayName,
      username: users.username,
      role: users.role,
      totalPredictions: sql<number>`count(*)::int`,
      correctPredictions: correctCountExpr,
      lastCorrectVoteAt: lastCorrectVoteExpr,
    })
    .from(matchPredictions)
    .innerJoin(
      matches,
      and(
        eq(matchPredictions.matchId, matches.id),
        eq(matchPredictions.tournamentId, matches.tournamentId),
        isNotNull(matches.winnerTeamId),
      ),
    )
    .innerJoin(users, eq(matchPredictions.userId, users.id))
    .where(eq(matchPredictions.tournamentId, tournamentId))
    .groupBy(users.id, users.displayName, users.username, users.role)
    .orderBy(
      desc(correctCountExpr),
      sql`${lastCorrectVoteExpr} ASC NULLS LAST`,
    );

  return rankPredictionLeaderboard(
    rows.map((row) => ({
      userId: row.userId,
      displayName: row.displayName,
      username: row.username,
      role: row.role,
      correctPredictions: Number(row.correctPredictions),
      totalPredictions: Number(row.totalPredictions),
      lastCorrectVoteAt: toEpochMs(row.lastCorrectVoteAt),
    })),
  );
}
