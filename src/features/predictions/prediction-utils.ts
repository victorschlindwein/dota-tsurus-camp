import { z } from "zod";
import type { MatchStatus, UserRole } from "../../types/domain.ts";

export const predictMatchSchema = z.object({
  predictedWinnerTeamId: z
    .string({ error: "Selecione o time vencedor." })
    .trim()
    .min(1, "Selecione o time vencedor."),
});

export interface MatchPredictionEligibilityInput {
  teamAId: string | null;
  teamBId: string | null;
  status: MatchStatus;
  winnerTeamId: string | null;
}

export type CanPredictMatchResult =
  { ok: true } | { ok: false; code: string; error: string };

/**
 * Checks whether a match is still open for pre-game predictions.
 * Both teams must be assigned, no winner decided, and status must not be LIVE/FINISHED.
 */
export function canPredictMatch(
  match: MatchPredictionEligibilityInput,
): CanPredictMatchResult {
  if (!match.teamAId || !match.teamBId) {
    return {
      ok: false,
      code: "TEAMS_NOT_DEFINED",
      error: "A partida ainda não possui ambos os times definidos.",
    };
  }

  if (match.status === "LIVE") {
    return {
      ok: false,
      code: "MATCH_ALREADY_STARTED",
      error: "Os palpites foram encerrados porque a partida já iniciou.",
    };
  }

  if (match.status === "FINISHED" || match.winnerTeamId !== null) {
    return {
      ok: false,
      code: "MATCH_ALREADY_FINISHED",
      error: "Os palpites foram encerrados porque a partida já foi finalizada.",
    };
  }

  if (match.status !== "READY" && match.status !== "PENDING") {
    return {
      ok: false,
      code: "MATCH_LOCKED",
      error: "Esta partida não está aberta para palpites.",
    };
  }

  return { ok: true };
}

/**
 * Verifies that the predicted winner belongs to one of the two sides of the match.
 */
export function isPredictedTeamInMatch(
  match: Pick<MatchPredictionEligibilityInput, "teamAId" | "teamBId">,
  predictedWinnerTeamId: string,
): boolean {
  return (
    predictedWinnerTeamId === match.teamAId ||
    predictedWinnerTeamId === match.teamBId
  );
}

export interface MatchVoteRecord {
  userId: string;
  displayName: string;
  predictedWinnerTeamId: string;
  createdAt: Date | number;
}

export interface MatchPredictionVoterDTO {
  userId: string;
  displayName: string;
  createdAt: number;
}

export interface MatchPredictionTeamSummaryDTO {
  teamId: string | null;
  count: number;
  percentage: number;
  voters: MatchPredictionVoterDTO[];
}

export interface MatchPredictionSummaryDTO {
  matchId: string;
  totalVotes: number;
  teamA: MatchPredictionTeamSummaryDTO;
  teamB: MatchPredictionTeamSummaryDTO;
  userPredictedTeamId: string | null;
}

export interface ComputeMatchVoteBreakdownInput {
  matchId: string;
  teamAId: string | null;
  teamBId: string | null;
  votes: ReadonlyArray<MatchVoteRecord>;
  viewerUserId?: string | null;
}

function normalizeTimestampMs(value: Date | number): number {
  return value instanceof Date ? value.getTime() : value;
}

/**
 * Aggregates raw prediction votes for a match into team counts, percentages,
 * chronologically ordered voter lists, and the current viewer's pick.
 */
export function computeMatchVoteBreakdown(
  input: ComputeMatchVoteBreakdownInput,
): MatchPredictionSummaryDTO {
  const teamAVoters: MatchPredictionVoterDTO[] = [];
  const teamBVoters: MatchPredictionVoterDTO[] = [];
  let userPredictedTeamId: string | null = null;

  for (const vote of input.votes) {
    const voter: MatchPredictionVoterDTO = {
      userId: vote.userId,
      displayName: vote.displayName,
      createdAt: normalizeTimestampMs(vote.createdAt),
    };

    if (input.teamAId && vote.predictedWinnerTeamId === input.teamAId) {
      teamAVoters.push(voter);
    } else if (input.teamBId && vote.predictedWinnerTeamId === input.teamBId) {
      teamBVoters.push(voter);
    }

    if (input.viewerUserId && vote.userId === input.viewerUserId) {
      userPredictedTeamId = vote.predictedWinnerTeamId;
    }
  }

  const compareVoters = (
    a: MatchPredictionVoterDTO,
    b: MatchPredictionVoterDTO,
  ): number => {
    if (a.createdAt !== b.createdAt) {
      return a.createdAt - b.createdAt;
    }
    return a.userId.localeCompare(b.userId);
  };

  teamAVoters.sort(compareVoters);
  teamBVoters.sort(compareVoters);

  const teamACount = teamAVoters.length;
  const teamBCount = teamBVoters.length;
  const totalVotes = teamACount + teamBCount;

  const teamAPercentage =
    totalVotes > 0 ? Math.round((teamACount / totalVotes) * 100) : 0;
  const teamBPercentage = totalVotes > 0 ? 100 - teamAPercentage : 0;

  return {
    matchId: input.matchId,
    totalVotes,
    teamA: {
      teamId: input.teamAId,
      count: teamACount,
      percentage: teamAPercentage,
      voters: teamAVoters,
    },
    teamB: {
      teamId: input.teamBId,
      count: teamBCount,
      percentage: teamBPercentage,
      voters: teamBVoters,
    },
    userPredictedTeamId,
  };
}

export interface PredictionLeaderboardInputRow {
  userId: string;
  displayName: string;
  username: string;
  role: UserRole;
  correctPredictions: number;
  totalPredictions: number;
  lastCorrectVoteAt: Date | number | null;
}

export interface PredictionLeaderboardRowDTO {
  rank: number;
  userId: string;
  displayName: string;
  username: string;
  role: UserRole;
  correctPredictions: number;
  totalPredictions: number;
  lastCorrectVoteAt: number | null;
}

/**
 * Sorts and ranks prediction leaderboard rows by `correctPredictions DESC`,
 * then `lastCorrectVoteAt ASC` (nulls last), assigning the same rank on exact ties.
 */
export function rankPredictionLeaderboard(
  rows: ReadonlyArray<PredictionLeaderboardInputRow>,
): PredictionLeaderboardRowDTO[] {
  const normalized = rows.map((row) => ({
    userId: row.userId,
    displayName: row.displayName,
    username: row.username,
    role: row.role,
    correctPredictions: row.correctPredictions,
    totalPredictions: row.totalPredictions,
    lastCorrectVoteAt:
      row.lastCorrectVoteAt === null
        ? null
        : normalizeTimestampMs(row.lastCorrectVoteAt),
  }));

  normalized.sort((a, b) => {
    if (b.correctPredictions !== a.correctPredictions) {
      return b.correctPredictions - a.correctPredictions;
    }

    if (a.lastCorrectVoteAt === null && b.lastCorrectVoteAt !== null) {
      return 1;
    }
    if (a.lastCorrectVoteAt !== null && b.lastCorrectVoteAt === null) {
      return -1;
    }
    if (
      a.lastCorrectVoteAt !== null &&
      b.lastCorrectVoteAt !== null &&
      a.lastCorrectVoteAt !== b.lastCorrectVoteAt
    ) {
      return a.lastCorrectVoteAt - b.lastCorrectVoteAt;
    }

    const nameCmp = a.displayName.localeCompare(b.displayName, "pt-BR");
    if (nameCmp !== 0) {
      return nameCmp;
    }

    return a.userId.localeCompare(b.userId);
  });

  const ranked: PredictionLeaderboardRowDTO[] = [];
  for (let i = 0; i < normalized.length; i += 1) {
    const current = normalized[i]!;
    const prev = i > 0 ? normalized[i - 1]! : null;
    const isExactTieWithPrev =
      prev !== null &&
      prev.correctPredictions === current.correctPredictions &&
      prev.lastCorrectVoteAt === current.lastCorrectVoteAt;

    const rank = isExactTieWithPrev ? ranked[i - 1]!.rank : i + 1;
    ranked.push({
      rank,
      ...current,
    });
  }

  return ranked;
}
