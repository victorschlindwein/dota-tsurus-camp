import type { PlayerDTO } from "../../types/domain.ts";

export const TOTAL_DRAFT_ROUNDS = 4;

export interface SnakeTurnResolution {
  roundNumber: number;
  pickInRound: number;
  targetDraftOrder: number;
  targetRosterSlot: number;
}

export interface DraftTeamInput {
  id: string;
  name: string;
  tag: string;
  draftOrder: number | null;
  captainPlayerId: string | null;
}

export interface DraftPlayerInput {
  id: string;
  tournamentId: string;
  status: "AVAILABLE" | "DRAFTED";
  isCaptain: boolean;
  teamId: string | null;
  draftSlot: number | null;
}

export type DraftPreconditionResult =
  | {
      ok: true;
      totalTeams: number;
      orderedTeams: Array<
        DraftTeamInput & { draftOrder: number; captainPlayerId: string }
      >;
    }
  | {
      ok: false;
      code:
        | "MIN_TEAMS_NOT_MET"
        | "CAPTAINS_INCOMPLETE"
        | "INVALID_DRAFT_ORDER"
        | "INSUFFICIENT_PLAYERS";
      error: string;
    };

/**
 * Resolves the active team draft order and roster slot for a 0-based Snake Draft pick index.
 */
export function resolveSnakeTurn(
  pickIndex: number,
  totalTeams: number,
): SnakeTurnResolution {
  if (!Number.isInteger(totalTeams) || totalTeams < 4) {
    throw new Error(`totalTeams must be an integer >= 4 (got ${totalTeams})`);
  }
  const totalPicks = totalTeams * TOTAL_DRAFT_ROUNDS;
  if (
    !Number.isInteger(pickIndex) ||
    pickIndex < 0 ||
    pickIndex >= totalPicks
  ) {
    throw new Error(
      `pickIndex ${pickIndex} out of bounds for ${totalTeams} teams (0..${totalPicks - 1})`,
    );
  }

  const roundNumber = Math.floor(pickIndex / totalTeams) + 1;
  const offset = pickIndex % totalTeams;
  const isOddRound = roundNumber % 2 === 1;
  const targetDraftOrder = isOddRound ? offset + 1 : totalTeams - offset;

  return {
    roundNumber,
    pickInRound: offset + 1,
    targetDraftOrder,
    targetRosterSlot: roundNumber + 1,
  };
}

/**
 * Builds the full 4*N sequence of team IDs for rendering and advancing the Snake Draft.
 */
export function buildPickOrderTeamIds(
  teams: ReadonlyArray<{ id: string; draftOrder: number | null }>,
): string[] {
  const totalTeams = teams.length;
  if (totalTeams < 4) {
    throw new Error(`At least 4 teams are required (got ${totalTeams})`);
  }

  const byOrder = new Map<number, string>();
  for (const team of teams) {
    if (
      team.draftOrder === null ||
      !Number.isInteger(team.draftOrder) ||
      team.draftOrder < 1 ||
      team.draftOrder > totalTeams
    ) {
      throw new Error(
        `Invalid draftOrder ${team.draftOrder} for team ${team.id}`,
      );
    }
    if (byOrder.has(team.draftOrder)) {
      throw new Error(`Duplicate draftOrder ${team.draftOrder}`);
    }
    byOrder.set(team.draftOrder, team.id);
  }

  const totalPicks = totalTeams * TOTAL_DRAFT_ROUNDS;
  const sequence: string[] = [];
  for (let pickIndex = 0; pickIndex < totalPicks; pickIndex++) {
    const turn = resolveSnakeTurn(pickIndex, totalTeams);
    const teamId = byOrder.get(turn.targetDraftOrder);
    if (!teamId) {
      throw new Error(`Missing team for draftOrder ${turn.targetDraftOrder}`);
    }
    sequence.push(teamId);
  }

  return sequence;
}

/**
 * Checks whether a player is eligible to be drafted in the given tournament.
 */
export function isPlayerEligibleForDraft(
  player: Pick<PlayerDTO, "tournamentId" | "status" | "isCaptain" | "teamId">,
  tournamentId: string,
): boolean {
  return (
    player.tournamentId === tournamentId &&
    player.status === "AVAILABLE" &&
    !player.isCaptain &&
    player.teamId === null
  );
}

/**
 * Validates all preconditions required to transition a tournament from DRAFT_PENDING to DRAFT_ACTIVE.
 */
export function validateDraftPreconditions(params: {
  tournamentId: string;
  teams: ReadonlyArray<DraftTeamInput>;
  players: ReadonlyArray<DraftPlayerInput>;
}): DraftPreconditionResult {
  const { tournamentId, teams, players } = params;
  const totalTeams = teams.length;

  if (totalTeams < 4) {
    return {
      ok: false,
      code: "MIN_TEAMS_NOT_MET",
      error: `São necessários pelo menos 4 times para iniciar o draft (atual: ${totalTeams}).`,
    };
  }

  const playerMap = new Map(players.map((p) => [p.id, p]));
  for (const team of teams) {
    if (!team.captainPlayerId) {
      return {
        ok: false,
        code: "CAPTAINS_INCOMPLETE",
        error: `O time ${team.name} (${team.tag}) não possui capitão vinculado.`,
      };
    }
    const captain = playerMap.get(team.captainPlayerId);
    if (
      !captain ||
      captain.tournamentId !== tournamentId ||
      captain.teamId !== team.id ||
      !captain.isCaptain ||
      captain.draftSlot !== 1
    ) {
      return {
        ok: false,
        code: "CAPTAINS_INCOMPLETE",
        error: `O capitão do time ${team.name} (${team.tag}) está inconsistente.`,
      };
    }
  }

  const seenOrders = new Set<number>();
  for (const team of teams) {
    if (
      team.draftOrder === null ||
      !Number.isInteger(team.draftOrder) ||
      team.draftOrder < 1 ||
      team.draftOrder > totalTeams ||
      seenOrders.has(team.draftOrder)
    ) {
      return {
        ok: false,
        code: "INVALID_DRAFT_ORDER",
        error: `A ordem de draft deve ser única e contígua de 1 até ${totalTeams}.`,
      };
    }
    seenOrders.add(team.draftOrder);
  }

  const availablePoolCount = players.filter(
    (p) =>
      p.tournamentId === tournamentId &&
      p.status === "AVAILABLE" &&
      !p.isCaptain &&
      p.teamId === null,
  ).length;

  const requiredPlayers = totalTeams * TOTAL_DRAFT_ROUNDS;
  if (availablePoolCount < requiredPlayers) {
    return {
      ok: false,
      code: "INSUFFICIENT_PLAYERS",
      error: `São necessários pelo menos ${requiredPlayers} jogadores disponíveis não-capitães (atual: ${availablePoolCount}).`,
    };
  }

  const orderedTeams = [...teams]
    .sort((a, b) => (a.draftOrder ?? 0) - (b.draftOrder ?? 0))
    .map((team) => ({
      ...team,
      draftOrder: team.draftOrder as number,
      captainPlayerId: team.captainPlayerId as string,
    }));

  return {
    ok: true,
    totalTeams,
    orderedTeams,
  };
}
