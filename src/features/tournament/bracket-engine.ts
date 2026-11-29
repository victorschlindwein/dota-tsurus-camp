import type {
  MatchStage,
  MatchStatus,
  PlayoffSeriesBestOf,
  TournamentStatus,
} from "../../types/domain.ts";
import type { MatchDTO } from "../../types/realtime.ts";

export interface SeededTeamInput {
  teamId: string;
  seed: number;
}

export interface GeneratedPlayoffMatch extends MatchDTO {
  id: string;
}

interface DraftBracketNode {
  id: string;
  stage: Exclude<MatchStage, "GROUP_STAGE">;
  bracketSlot: string;
  roundNumber: number;
  matchOrder: number;
  bestOf: PlayoffSeriesBestOf;
  teamAId: string | null;
  teamBId: string | null;
  nextWinnerMatchId: string | null;
  nextWinnerSlot: "A" | "B" | null;
  nextLoserMatchId: string | null;
  nextLoserSlot: "A" | "B" | null;
}

type LowerSlotRef =
  | { kind: "bye" }
  | { kind: "team"; teamId: string }
  | { kind: "match"; node: DraftBracketNode };

function buildBalancedSeeding(size: number): number[] {
  let seeds = [1];
  while (seeds.length < size) {
    const nextSize = seeds.length * 2;
    const next: number[] = [];
    for (const s of seeds) {
      next.push(s, nextSize + 1 - s);
    }
    seeds = next;
  }
  return seeds;
}

function assignSourceToTarget(
  source: LowerSlotRef,
  target: DraftBracketNode,
  slot: "A" | "B",
) {
  if (source.kind === "team") {
    if (slot === "A") {
      target.teamAId = source.teamId;
    } else {
      target.teamBId = source.teamId;
    }
  } else if (source.kind === "match") {
    source.node.nextWinnerMatchId = target.id;
    source.node.nextWinnerSlot = slot;
  }
}

/**
 * Generates an ASYMMETRIC_DOUBLE_ELIMINATION bracket for any N >= 4 teams.
 * Produces exactly N + 2 matches with static BYEs allocated directly into target slots.
 */
export function generatePlayoffBracket(params: {
  seededTeams: ReadonlyArray<SeededTeamInput>;
  playoffBestOf: PlayoffSeriesBestOf;
  grandFinalBestOf: PlayoffSeriesBestOf;
  createId?: () => string;
}): GeneratedPlayoffMatch[] {
  const { seededTeams, playoffBestOf, grandFinalBestOf } = params;
  const n = seededTeams.length;
  if (n < 4) {
    throw new Error(
      `At least 4 seeded teams are required for playoffs (got ${n})`,
    );
  }

  const seedMap = new Map<number, string>();
  for (const entry of seededTeams) {
    if (!Number.isInteger(entry.seed) || entry.seed < 1 || entry.seed > n) {
      throw new Error(`Invalid seed ${entry.seed} for ${n} teams`);
    }
    if (seedMap.has(entry.seed)) {
      throw new Error(`Duplicate seed ${entry.seed}`);
    }
    seedMap.set(entry.seed, entry.teamId);
  }

  let autoCounter = 1;
  const makeId = params.createId ?? (() => `po-match-${autoCounter++}`);

  let orderCounter = 1;
  const nodes: DraftBracketNode[] = [];

  const createNode = (
    stage: Exclude<MatchStage, "GROUP_STAGE">,
    bracketSlot: string,
    roundNumber: number,
    bestOf: PlayoffSeriesBestOf,
    teamAId: string | null = null,
    teamBId: string | null = null,
  ): DraftBracketNode => {
    const node: DraftBracketNode = {
      id: makeId(),
      stage,
      bracketSlot,
      roundNumber,
      matchOrder: orderCounter++,
      bestOf,
      teamAId,
      teamBId,
      nextWinnerMatchId: null,
      nextWinnerSlot: null,
      nextLoserMatchId: null,
      nextLoserSlot: null,
    };
    nodes.push(node);
    return node;
  };

  // 1. Fixed Upper Bracket & Grand Final (Seeds 1..4)
  const ubR1M1 = createNode(
    "UPPER_BRACKET",
    "UB_R1_M1",
    1,
    playoffBestOf,
    seedMap.get(1)!,
    seedMap.get(4)!,
  );
  const ubR1M2 = createNode(
    "UPPER_BRACKET",
    "UB_R1_M2",
    1,
    playoffBestOf,
    seedMap.get(2)!,
    seedMap.get(3)!,
  );
  const ubFinal = createNode("UPPER_BRACKET", "UB_FINAL", 2, playoffBestOf);
  const grandFinal = createNode(
    "GRAND_FINAL",
    "GRAND_FINAL",
    1,
    grandFinalBestOf,
  );

  ubR1M1.nextWinnerMatchId = ubFinal.id;
  ubR1M1.nextWinnerSlot = "A";
  ubR1M2.nextWinnerMatchId = ubFinal.id;
  ubR1M2.nextWinnerSlot = "B";

  ubFinal.nextWinnerMatchId = grandFinal.id;
  ubFinal.nextWinnerSlot = "A";

  // 2. Dynamic Lower Bracket (M = N - 4 initial Lower teams: Seeds 5..N)
  const m = n - 4;
  let lbFinalRound = 2;

  if (m === 0) {
    // N = 4: LU1 vs LU2 -> LB_FINAL(B)
    const lbR1 = createNode("LOWER_BRACKET", "LB_R1", 1, playoffBestOf);
    ubR1M1.nextLoserMatchId = lbR1.id;
    ubR1M1.nextLoserSlot = "A";
    ubR1M2.nextLoserMatchId = lbR1.id;
    ubR1M2.nextLoserSlot = "B";

    const lbFinal = createNode("LOWER_BRACKET", "LB_FINAL", 2, playoffBestOf);
    lbR1.nextWinnerMatchId = lbFinal.id;
    lbR1.nextWinnerSlot = "B";
    ubFinal.nextLoserMatchId = lbFinal.id;
    ubFinal.nextLoserSlot = "A";
    lbFinal.nextWinnerMatchId = grandFinal.id;
    lbFinal.nextWinnerSlot = "B";
  } else if (m === 1) {
    // N = 5: Seed 5 receives static bye to LB_R2(A); LU1 vs LU2 in LB_R1 -> LB_R2(B)
    const lbR1 = createNode("LOWER_BRACKET", "LB_R1", 1, playoffBestOf);
    ubR1M1.nextLoserMatchId = lbR1.id;
    ubR1M1.nextLoserSlot = "A";
    ubR1M2.nextLoserMatchId = lbR1.id;
    ubR1M2.nextLoserSlot = "B";

    const lbR2 = createNode(
      "LOWER_BRACKET",
      "LB_R2",
      2,
      playoffBestOf,
      seedMap.get(5)!,
      null,
    );
    lbR1.nextWinnerMatchId = lbR2.id;
    lbR1.nextWinnerSlot = "B";

    const lbFinal = createNode("LOWER_BRACKET", "LB_FINAL", 3, playoffBestOf);
    lbR2.nextWinnerMatchId = lbFinal.id;
    lbR2.nextWinnerSlot = "B";
    ubFinal.nextLoserMatchId = lbFinal.id;
    ubFinal.nextLoserSlot = "A";
    lbFinal.nextWinnerMatchId = grandFinal.id;
    lbFinal.nextWinnerSlot = "B";
  } else {
    // N >= 6 (M >= 2)
    const k = Math.ceil(Math.log2(m));
    const b = 2 ** k;
    const rawSeeding = buildBalancedSeeding(b);
    // Second half feeds Q_LU1 (contains localSeed 2 = Seed 6); first half feeds Q_LU2 (contains localSeed 1 = Seed 5).
    const orderedLocalSeeds = [
      ...rawSeeding.slice(b / 2),
      ...rawSeeding.slice(0, b / 2),
    ];

    let currentSlots: LowerSlotRef[] = orderedLocalSeeds.map((localSeed) => {
      if (localSeed > m) {
        return { kind: "bye" };
      }
      return { kind: "team", teamId: seedMap.get(localSeed + 4)! };
    });

    // Preliminary rounds 1 .. k - 1 reduce B slots down to 2 qualifiers [Q_LU1, Q_LU2].
    for (let round = 1; round <= k - 1; round++) {
      const nextSlots: LowerSlotRef[] = [];
      const pendingPairs: Array<{ left: LowerSlotRef; right: LowerSlotRef }> =
        [];

      for (let i = 0; i < currentSlots.length; i += 2) {
        const left = currentSlots[i]!;
        const right = currentSlots[i + 1]!;
        pendingPairs.push({ left, right });
      }

      const realMatchesCount = pendingPairs.filter(
        (p) => p.left.kind !== "bye" && p.right.kind !== "bye",
      ).length;

      let matchNum = 1;
      for (const pair of pendingPairs) {
        if (pair.left.kind === "bye" && pair.right.kind === "bye") {
          nextSlots.push({ kind: "bye" });
          continue;
        }
        if (pair.left.kind === "bye") {
          nextSlots.push(pair.right);
          continue;
        }
        if (pair.right.kind === "bye") {
          nextSlots.push(pair.left);
          continue;
        }

        const slotName =
          realMatchesCount === 1
            ? `LB_R${round}`
            : `LB_R${round}_M${matchNum++}`;
        const node = createNode(
          "LOWER_BRACKET",
          slotName,
          round,
          playoffBestOf,
        );
        assignSourceToTarget(pair.left, node, "A");
        assignSourceToTarget(pair.right, node, "B");
        nextSlots.push({ kind: "match", node });
      }

      currentSlots = nextSlots;
    }

    if (currentSlots.length !== 2) {
      throw new Error(
        `Expected 2 Lower qualifiers after reduction, got ${currentSlots.length}`,
      );
    }

    const qLu1 = currentSlots[0]!;
    const qLu2 = currentSlots[1]!;

    // Drop-in round (r_drop = k)
    const dropRound = k;
    const dropM1 = createNode(
      "LOWER_BRACKET",
      `LB_R${dropRound}_M1`,
      dropRound,
      playoffBestOf,
    );
    const dropM2 = createNode(
      "LOWER_BRACKET",
      `LB_R${dropRound}_M2`,
      dropRound,
      playoffBestOf,
    );

    ubR1M1.nextLoserMatchId = dropM1.id;
    ubR1M1.nextLoserSlot = "A";
    assignSourceToTarget(qLu1, dropM1, "B");

    ubR1M2.nextLoserMatchId = dropM2.id;
    ubR1M2.nextLoserSlot = "A";
    assignSourceToTarget(qLu2, dropM2, "B");

    // Lower Semifinal (r_semi = k + 1)
    const semiRound = dropRound + 1;
    const lbSemi = createNode(
      "LOWER_BRACKET",
      `LB_R${semiRound}`,
      semiRound,
      playoffBestOf,
    );
    dropM1.nextWinnerMatchId = lbSemi.id;
    dropM1.nextWinnerSlot = "A";
    dropM2.nextWinnerMatchId = lbSemi.id;
    dropM2.nextWinnerSlot = "B";

    // Lower Final (LB_FINAL)
    lbFinalRound = semiRound + 1;
    const lbFinal = createNode(
      "LOWER_BRACKET",
      "LB_FINAL",
      lbFinalRound,
      playoffBestOf,
    );
    ubFinal.nextLoserMatchId = lbFinal.id;
    ubFinal.nextLoserSlot = "A";
    lbSemi.nextWinnerMatchId = lbFinal.id;
    lbSemi.nextWinnerSlot = "B";

    lbFinal.nextWinnerMatchId = grandFinal.id;
    lbFinal.nextWinnerSlot = "B";
  }

  return nodes.map((node) => {
    const status: MatchStatus =
      node.teamAId !== null && node.teamBId !== null ? "READY" : "PENDING";
    return {
      id: node.id,
      stage: node.stage,
      bracketSlot: node.bracketSlot,
      roundNumber: node.roundNumber,
      matchOrder: node.matchOrder,
      bestOf: node.bestOf,
      teamAId: node.teamAId,
      teamBId: node.teamBId,
      scoreTeamA: 0,
      scoreTeamB: 0,
      killsTeamA: 0,
      killsTeamB: 0,
      isWalkover: false,
      winnerTeamId: null,
      loserTeamId: null,
      status,
      nextWinnerMatchId: node.nextWinnerMatchId,
      nextWinnerSlot: node.nextWinnerSlot,
      nextLoserMatchId: node.nextLoserMatchId,
      nextLoserSlot: node.nextLoserSlot,
      finishedAt: null,
    };
  });
}

export interface CascadeImpactResult {
  hasActiveOrFinishedDescendants: boolean;
  impactedMatchIds: string[];
  impactedBracketSlots: string[];
}

/**
 * Performs a BFS over reachable downstream nodes in the playoff DAG to detect LIVE or FINISHED descendants.
 */
export function dryRunCascadeImpact(
  matches: ReadonlyArray<MatchDTO>,
  sourceMatchId: string,
): CascadeImpactResult {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const source = byId.get(sourceMatchId);
  if (!source) {
    return {
      hasActiveOrFinishedDescendants: false,
      impactedMatchIds: [],
      impactedBracketSlots: [],
    };
  }

  const visited = new Set<string>();
  const queue: string[] = [];
  if (source.nextWinnerMatchId) queue.push(source.nextWinnerMatchId);
  if (source.nextLoserMatchId) queue.push(source.nextLoserMatchId);

  const impactedMatchIds: string[] = [];
  const impactedBracketSlots: string[] = [];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const node = byId.get(currentId);
    if (!node) continue;

    if (
      node.status === "LIVE" ||
      node.status === "FINISHED" ||
      node.winnerTeamId !== null ||
      node.scoreTeamA > 0 ||
      node.scoreTeamB > 0
    ) {
      impactedMatchIds.push(node.id);
      impactedBracketSlots.push(node.bracketSlot ?? node.id);
      if (node.nextWinnerMatchId) queue.push(node.nextWinnerMatchId);
      if (node.nextLoserMatchId) queue.push(node.nextLoserMatchId);
    }
  }

  return {
    hasActiveOrFinishedDescendants: impactedMatchIds.length > 0,
    impactedMatchIds,
    impactedBracketSlots,
  };
}

export type PlayoffMutationInput =
  | {
      type: "SET_RESULT";
      matchId: string;
      scoreTeamA: number;
      scoreTeamB: number;
      killsTeamA: number;
      killsTeamB: number;
      isWalkover: boolean;
      winnerTeamId: string;
      loserTeamId: string;
      finishedAt: number;
      confirmCascade: boolean;
    }
  | {
      type: "REVERT";
      matchId: string;
      confirmCascade: boolean;
    };

export type PlayoffCascadeMutationResult =
  | {
      ok: true;
      updatedMatches: MatchDTO[];
      tournamentStatus: Extract<TournamentStatus, "PLAYOFFS" | "FINISHED">;
    }
  | {
      ok: false;
      code: "CASCADE_CONFIRMATION_REQUIRED";
      error: string;
      impactedBracketSlots: string[];
    };

function clearDownstreamSlot(
  matchMap: Map<string, MatchDTO>,
  dirtyIds: Set<string>,
  targetMatchId: string | null,
  slot: "A" | "B" | null,
) {
  if (!targetMatchId || !slot) return;
  const target = matchMap.get(targetMatchId);
  if (!target) return;

  const updated: MatchDTO = { ...target };
  if (slot === "A") {
    updated.teamAId = null;
  } else {
    updated.teamBId = null;
  }

  const hadProgress =
    updated.status === "LIVE" ||
    updated.status === "FINISHED" ||
    updated.winnerTeamId !== null ||
    updated.scoreTeamA > 0 ||
    updated.scoreTeamB > 0;

  if (hadProgress) {
    clearDownstreamSlot(
      matchMap,
      dirtyIds,
      updated.nextWinnerMatchId,
      updated.nextWinnerSlot,
    );
    clearDownstreamSlot(
      matchMap,
      dirtyIds,
      updated.nextLoserMatchId,
      updated.nextLoserSlot,
    );

    updated.scoreTeamA = 0;
    updated.scoreTeamB = 0;
    updated.killsTeamA = 0;
    updated.killsTeamB = 0;
    updated.isWalkover = false;
    updated.winnerTeamId = null;
    updated.loserTeamId = null;
    updated.finishedAt = null;
  }

  updated.status = "PENDING";
  matchMap.set(updated.id, updated);
  dirtyIds.add(updated.id);
}

function assignTeamToDownstreamSlot(
  matchMap: Map<string, MatchDTO>,
  dirtyIds: Set<string>,
  targetMatchId: string | null,
  slot: "A" | "B" | null,
  teamId: string | null,
) {
  if (!targetMatchId || !slot || !teamId) return;
  const target = matchMap.get(targetMatchId);
  if (!target) return;

  const updated: MatchDTO = { ...target };
  if (slot === "A") {
    updated.teamAId = teamId;
  } else {
    updated.teamBId = teamId;
  }

  if (
    updated.status === "PENDING" &&
    updated.teamAId !== null &&
    updated.teamBId !== null
  ) {
    updated.status = "READY";
  }

  matchMap.set(updated.id, updated);
  dirtyIds.add(updated.id);
}

/**
 * Applies a playoff match result, edit, or revert while preserving DAG referential integrity
 * and leaving unaffected parallel branches (and static BYEs) intact.
 */
export function applyPlayoffMatchMutation(
  matches: ReadonlyArray<MatchDTO>,
  mutation: PlayoffMutationInput,
): PlayoffCascadeMutationResult {
  const matchMap = new Map(matches.map((m) => [m.id, { ...m }]));
  const current = matchMap.get(mutation.matchId);
  if (!current) {
    throw new Error(`Match ${mutation.matchId} not found`);
  }

  const dirtyIds = new Set<string>();

  if (mutation.type === "SET_RESULT") {
    const wasFinished =
      current.status === "FINISHED" && current.winnerTeamId !== null;
    const sameParticipants =
      wasFinished &&
      current.winnerTeamId === mutation.winnerTeamId &&
      current.loserTeamId === mutation.loserTeamId;

    if (wasFinished && !sameParticipants) {
      const impact = dryRunCascadeImpact(matches, current.id);
      if (impact.hasActiveOrFinishedDescendants && !mutation.confirmCascade) {
        return {
          ok: false,
          code: "CASCADE_CONFIRMATION_REQUIRED",
          error:
            "Alterar o vencedor desta partida afetará confrontos posteriores já iniciados ou finalizados.",
          impactedBracketSlots: impact.impactedBracketSlots,
        };
      }

      clearDownstreamSlot(
        matchMap,
        dirtyIds,
        current.nextWinnerMatchId,
        current.nextWinnerSlot,
      );
      clearDownstreamSlot(
        matchMap,
        dirtyIds,
        current.nextLoserMatchId,
        current.nextLoserSlot,
      );
    }

    const updatedCurrent: MatchDTO = {
      ...current,
      scoreTeamA: mutation.scoreTeamA,
      scoreTeamB: mutation.scoreTeamB,
      killsTeamA: mutation.isWalkover ? 0 : mutation.killsTeamA,
      killsTeamB: mutation.isWalkover ? 0 : mutation.killsTeamB,
      isWalkover: mutation.isWalkover,
      winnerTeamId: mutation.winnerTeamId,
      loserTeamId: mutation.loserTeamId,
      status: "FINISHED",
      finishedAt: mutation.finishedAt,
    };
    matchMap.set(updatedCurrent.id, updatedCurrent);
    dirtyIds.add(updatedCurrent.id);

    if (!sameParticipants) {
      assignTeamToDownstreamSlot(
        matchMap,
        dirtyIds,
        updatedCurrent.nextWinnerMatchId,
        updatedCurrent.nextWinnerSlot,
        updatedCurrent.winnerTeamId,
      );
      assignTeamToDownstreamSlot(
        matchMap,
        dirtyIds,
        updatedCurrent.nextLoserMatchId,
        updatedCurrent.nextLoserSlot,
        updatedCurrent.loserTeamId,
      );
    }
  } else {
    // REVERT
    const impact = dryRunCascadeImpact(matches, current.id);
    if (impact.hasActiveOrFinishedDescendants && !mutation.confirmCascade) {
      return {
        ok: false,
        code: "CASCADE_CONFIRMATION_REQUIRED",
        error:
          "Reverter esta partida afetará confrontos posteriores já iniciados ou finalizados.",
        impactedBracketSlots: impact.impactedBracketSlots,
      };
    }

    clearDownstreamSlot(
      matchMap,
      dirtyIds,
      current.nextWinnerMatchId,
      current.nextWinnerSlot,
    );
    clearDownstreamSlot(
      matchMap,
      dirtyIds,
      current.nextLoserMatchId,
      current.nextLoserSlot,
    );

    const reverted: MatchDTO = {
      ...current,
      scoreTeamA: 0,
      scoreTeamB: 0,
      killsTeamA: 0,
      killsTeamB: 0,
      isWalkover: false,
      winnerTeamId: null,
      loserTeamId: null,
      finishedAt: null,
      status:
        current.teamAId !== null && current.teamBId !== null
          ? "READY"
          : "PENDING",
    };
    matchMap.set(reverted.id, reverted);
    dirtyIds.add(reverted.id);
  }

  const grandFinal = Array.from(matchMap.values()).find(
    (m) => m.stage === "GRAND_FINAL",
  );
  const tournamentStatus: Extract<TournamentStatus, "PLAYOFFS" | "FINISHED"> =
    grandFinal?.status === "FINISHED" ? "FINISHED" : "PLAYOFFS";

  const updatedMatches = Array.from(dirtyIds)
    .map((id) => matchMap.get(id)!)
    .sort((a, b) => a.matchOrder - b.matchOrder);

  return {
    ok: true,
    updatedMatches,
    tournamentStatus,
  };
}
