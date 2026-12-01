import { z } from "zod";
import { buildPickOrderTeamIds } from "../draft/draft-engine.ts";
import type {
  DraftSessionState,
  PlayerStatus,
  TournamentStatus,
  UserRole,
} from "../../types/domain.ts";

export const mockDraftPickSchema = z.object({
  pickOrder: z
    .number({ error: "Ordem do pick deve ser um número inteiro." })
    .int("Ordem do pick deve ser um número inteiro.")
    .min(1, "Ordem do pick deve ser maior ou igual a 1."),
  teamId: z
    .string({ error: "Selecione o time do slot." })
    .trim()
    .min(1, "Selecione o time do slot."),
  playerId: z
    .string({ error: "Selecione o jogador do slot." })
    .trim()
    .min(1, "Selecione o jogador do slot."),
});

export const saveMockDraftSchema = z.object({
  picks: z
    .array(mockDraftPickSchema, {
      error: "Envie a lista completa de picks da simulação.",
    })
    .min(1, "A simulação precisa conter ao menos um pick."),
});

export type SaveMockDraftInput = z.infer<typeof saveMockDraftSchema>;
export type MockDraftPickInput = z.infer<typeof mockDraftPickSchema>;

export type CanSaveMockDraftResult =
  | { ok: true }
  | {
      ok: false;
      code: "TOURNAMENT_DRAFT_STARTED" | "DRAFT_ALREADY_STARTED";
      error: string;
    };

/**
 * Checks whether a tournament is still in the pre-draft window where
 * users may create or update their saved mock draft simulation.
 */
export function canSaveMockDraft(
  tournamentStatus: TournamentStatus,
  draftSessionState: DraftSessionState | null | undefined,
): CanSaveMockDraftResult {
  if (tournamentStatus !== "DRAFT_PENDING") {
    return {
      ok: false,
      code: "TOURNAMENT_DRAFT_STARTED",
      error:
        "O simulador foi encerrado porque o draft oficial já iniciou ou foi concluído.",
    };
  }

  if (
    draftSessionState !== null &&
    draftSessionState !== undefined &&
    draftSessionState !== "PENDING"
  ) {
    return {
      ok: false,
      code: "DRAFT_ALREADY_STARTED",
      error:
        "O simulador foi encerrado porque o draft oficial já iniciou ou foi concluído.",
    };
  }

  return { ok: true };
}

export interface MockDraftTeamInput {
  id: string;
  draftOrder: number | null;
}

export interface MockDraftPoolPlayerInput {
  id: string;
  isCaptain?: boolean;
  status?: PlayerStatus;
  teamId?: string | null;
}

export interface ValidateMockDraftSubmissionInput {
  picks: ReadonlyArray<MockDraftPickInput>;
  teams: ReadonlyArray<MockDraftTeamInput>;
  poolPlayers: ReadonlyArray<MockDraftPoolPlayerInput>;
}

export type MockDraftValidationErrorCode =
  | "DRAFT_ORDER_NOT_READY"
  | "INCOMPLETE_SIMULATION"
  | "INVALID_PICK_ORDER"
  | "DUPLICATE_PICK_ORDER"
  | "TEAM_MISMATCH"
  | "DUPLICATE_PLAYER"
  | "PLAYER_NOT_ELIGIBLE";

export type ValidateMockDraftSubmissionResult =
  | {
      ok: true;
      normalizedPicks: MockDraftPickInput[];
      expectedTotalPicks: number;
    }
  | {
      ok: false;
      code: MockDraftValidationErrorCode;
      error: string;
    };

/**
 * Validates that a submitted mock draft covers all 4*N Snake Draft slots
 * in contiguous 1-based order, matches each slot's official Snake team,
 * uses only eligible non-captain pool players, and contains no duplicate players.
 */
export function validateMockDraftSubmission(
  input: ValidateMockDraftSubmissionInput,
): ValidateMockDraftSubmissionResult {
  let expectedTeamIds: string[];
  try {
    expectedTeamIds = buildPickOrderTeamIds(input.teams);
  } catch {
    return {
      ok: false,
      code: "DRAFT_ORDER_NOT_READY",
      error:
        "A ordem oficial de Snake Draft dos times ainda não está configurada para simulação.",
    };
  }

  const expectedTotalPicks = expectedTeamIds.length;
  if (input.picks.length !== expectedTotalPicks) {
    return {
      ok: false,
      code: "INCOMPLETE_SIMULATION",
      error: `A simulação deve preencher todos os ${expectedTotalPicks} slots do Snake Draft (enviado: ${input.picks.length}).`,
    };
  }

  const poolPlayerMap = new Map<string, MockDraftPoolPlayerInput>(
    input.poolPlayers.map((player) => [player.id, player]),
  );

  const seenPickOrders = new Set<number>();
  const seenPlayerIds = new Set<string>();
  const normalizedPicks: MockDraftPickInput[] = [];

  for (const pick of input.picks) {
    if (
      !Number.isInteger(pick.pickOrder) ||
      pick.pickOrder < 1 ||
      pick.pickOrder > expectedTotalPicks
    ) {
      return {
        ok: false,
        code: "INVALID_PICK_ORDER",
        error: `Slot #${pick.pickOrder} fora do intervalo válido (1..${expectedTotalPicks}).`,
      };
    }

    if (seenPickOrders.has(pick.pickOrder)) {
      return {
        ok: false,
        code: "DUPLICATE_PICK_ORDER",
        error: `O slot #${pick.pickOrder} foi enviado mais de uma vez.`,
      };
    }
    seenPickOrders.add(pick.pickOrder);

    const expectedTeamId = expectedTeamIds[pick.pickOrder - 1];
    if (!expectedTeamId || pick.teamId !== expectedTeamId) {
      return {
        ok: false,
        code: "TEAM_MISMATCH",
        error: `O slot #${pick.pickOrder} não corresponde ao time esperado na ordem Snake Draft.`,
      };
    }

    if (seenPlayerIds.has(pick.playerId)) {
      return {
        ok: false,
        code: "DUPLICATE_PLAYER",
        error: "Cada jogador pode ser selecionado apenas uma vez na simulação.",
      };
    }
    seenPlayerIds.add(pick.playerId);

    const poolPlayer = poolPlayerMap.get(pick.playerId);
    if (
      !poolPlayer ||
      poolPlayer.isCaptain === true ||
      (poolPlayer.status !== undefined && poolPlayer.status !== "AVAILABLE") ||
      (poolPlayer.teamId !== undefined && poolPlayer.teamId !== null)
    ) {
      return {
        ok: false,
        code: "PLAYER_NOT_ELIGIBLE",
        error:
          "Um ou mais jogadores selecionados não são elegíveis para o draft.",
      };
    }

    normalizedPicks.push({
      pickOrder: pick.pickOrder,
      teamId: pick.teamId,
      playerId: pick.playerId,
    });
  }

  normalizedPicks.sort((a, b) => a.pickOrder - b.pickOrder);

  return {
    ok: true,
    normalizedPicks,
    expectedTotalPicks,
  };
}

export interface MockDraftSimulationPickDTO {
  id: number;
  pickOrder: number;
  teamId: string;
  playerId: string;
}

export interface MockDraftSimulationDTO {
  id: number;
  tournamentId: string;
  userId: string;
  createdAt: number;
  picks: MockDraftSimulationPickDTO[];
}

export interface MockDraftStateDTO {
  canSave: boolean;
  lockReason: string | null;
  draftState: DraftSessionState | null;
  userSimulation: MockDraftSimulationDTO | null;
  totalSimulations: number;
}

export interface MockDraftSimulationRecord {
  id: number;
  userId: string;
  displayName: string;
  username: string;
  role: UserRole;
  createdAt: Date | number;
}

export interface MockDraftSimulationPickRecord {
  simulationId: number;
  pickOrder: number;
  teamId: string;
  playerId: string;
}

export interface OfficialDraftPickRecord {
  pickIndex: number;
  teamId: string;
  playerId: string;
}

export interface ComputeSimulationScoreAndRankInput {
  simulations: ReadonlyArray<MockDraftSimulationRecord>;
  simulationPicks: ReadonlyArray<MockDraftSimulationPickRecord>;
  officialDraftPicks: ReadonlyArray<OfficialDraftPickRecord>;
}

export interface MockDraftRankingRowDTO {
  rank: number;
  simulationId: number;
  userId: string;
  displayName: string;
  username: string;
  role: UserRole;
  exactTeamMatches: number;
  exactSlotMatches: number;
  totalPredictedPicks: number;
  createdAt: number;
}

export interface MockDraftRankingResponseDTO {
  totalOfficialPicks: number;
  totalExpectedPicks: number;
  ranking: MockDraftRankingRowDTO[];
}

function normalizeTimestampMs(value: Date | number): number {
  return value instanceof Date ? value.getTime() : value;
}

/**
 * Scores saved mock draft simulations against official tournament `draft_picks`
 * by matching `(teamId, playerId)` pairs (and tracking exact slot hits as extra info),
 * sorting by `exactTeamMatches DESC`, `createdAt ASC`, and sharing rank on exact ties.
 */
export function computeSimulationScoreAndRank(
  input: ComputeSimulationScoreAndRankInput,
): MockDraftRankingRowDTO[] {
  const officialTeamPlayerPairs = new Set<string>();
  const officialExactSlotKeys = new Set<string>();

  for (const officialPick of input.officialDraftPicks) {
    officialTeamPlayerPairs.add(
      `${officialPick.teamId}\0${officialPick.playerId}`,
    );
    officialExactSlotKeys.add(
      `${officialPick.pickIndex + 1}\0${officialPick.teamId}\0${officialPick.playerId}`,
    );
  }

  const picksBySimulationId = new Map<
    number,
    MockDraftSimulationPickRecord[]
  >();
  for (const simPick of input.simulationPicks) {
    const existing = picksBySimulationId.get(simPick.simulationId);
    if (existing) {
      existing.push(simPick);
    } else {
      picksBySimulationId.set(simPick.simulationId, [simPick]);
    }
  }

  const scored = input.simulations.map((sim) => {
    const picks = picksBySimulationId.get(sim.id) ?? [];
    let exactTeamMatches = 0;
    let exactSlotMatches = 0;

    for (const pick of picks) {
      if (officialTeamPlayerPairs.has(`${pick.teamId}\0${pick.playerId}`)) {
        exactTeamMatches += 1;
      }
      if (
        officialExactSlotKeys.has(
          `${pick.pickOrder}\0${pick.teamId}\0${pick.playerId}`,
        )
      ) {
        exactSlotMatches += 1;
      }
    }

    return {
      simulationId: sim.id,
      userId: sim.userId,
      displayName: sim.displayName,
      username: sim.username,
      role: sim.role,
      exactTeamMatches,
      exactSlotMatches,
      totalPredictedPicks: picks.length,
      createdAt: normalizeTimestampMs(sim.createdAt),
    };
  });

  scored.sort((a, b) => {
    if (b.exactTeamMatches !== a.exactTeamMatches) {
      return b.exactTeamMatches - a.exactTeamMatches;
    }

    if (a.createdAt !== b.createdAt) {
      return a.createdAt - b.createdAt;
    }

    const nameCmp = a.displayName.localeCompare(b.displayName, "pt-BR");
    if (nameCmp !== 0) {
      return nameCmp;
    }

    const userCmp = a.userId.localeCompare(b.userId);
    if (userCmp !== 0) {
      return userCmp;
    }

    return a.simulationId - b.simulationId;
  });

  const ranked: MockDraftRankingRowDTO[] = [];
  for (let i = 0; i < scored.length; i += 1) {
    const current = scored[i];
    if (!current) continue;

    const prev = i > 0 ? scored[i - 1] : undefined;
    const prevRanked = i > 0 ? ranked[i - 1] : undefined;
    const isExactTieWithPrev =
      prev !== undefined &&
      prevRanked !== undefined &&
      prev.exactTeamMatches === current.exactTeamMatches &&
      prev.createdAt === current.createdAt;

    const rank = isExactTieWithPrev ? prevRanked.rank : i + 1;
    ranked.push({
      rank,
      ...current,
    });
  }

  return ranked;
}
