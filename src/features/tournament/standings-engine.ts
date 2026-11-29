import type {
  GroupSeriesBestOf,
  MatchBestOf,
  MatchStage,
} from "../../types/domain.ts";
import type {
  GroupStandingRowDTO,
  MatchDTO,
  TiebreakerNote,
} from "../../types/realtime.ts";

export interface GeneratedGroupMatch {
  stage: "GROUP_STAGE";
  bracketSlot: string;
  roundNumber: number;
  matchOrder: number;
  bestOf: GroupSeriesBestOf;
  teamAId: string;
  teamBId: string;
  status: "READY";
}

export interface ScoreValidationInput {
  bestOf: MatchBestOf;
  stage: MatchStage;
  scoreTeamA: number;
  scoreTeamB: number;
  killsTeamA: number;
  killsTeamB: number;
  isWalkover: boolean;
  teamAId: string;
  teamBId: string;
}

export type ScoreValidationResult =
  | {
      ok: true;
      winnerTeamId: string | null;
      loserTeamId: string | null;
    }
  | {
      ok: false;
      code:
        | "INVALID_BEST_OF_STAGE"
        | "INVALID_SCORE"
        | "WALKOVER_KILLS_MUST_BE_ZERO"
        | "INVALID_KILLS";
      error: string;
    };

export interface StandingTeamInput {
  id: string;
  name: string;
  tag: string;
}

/**
 * Generates a Single Round Robin schedule using Berger's circle algorithm for N >= 4.
 * For odd N, virtual BYE pairings are discarded without creating dummy matches.
 */
export function generateRoundRobinMatches(
  teams: ReadonlyArray<{ id: string }>,
  bestOf: GroupSeriesBestOf,
): GeneratedGroupMatch[] {
  const n = teams.length;
  if (n < 4) {
    throw new Error(`At least 4 teams are required for Round Robin (got ${n})`);
  }

  const BYE = "__BYE__";
  const ring: string[] = teams.map((t) => t.id);
  if (n % 2 === 1) {
    ring.push(BYE);
  }

  const effectiveN = ring.length;
  const totalRounds = effectiveN - 1;
  const half = effectiveN / 2;
  const fixed = ring[0]!;
  let rotating = ring.slice(1);

  const generated: GeneratedGroupMatch[] = [];
  let globalMatchOrder = 1;

  for (let roundIdx = 0; roundIdx < totalRounds; roundIdx++) {
    const roundNumber = roundIdx + 1;
    const roundArrangement = [fixed, ...rotating];
    let matchInRound = 1;

    for (let i = 0; i < half; i++) {
      const left = roundArrangement[i]!;
      const right = roundArrangement[effectiveN - 1 - i]!;

      if (left === BYE || right === BYE) {
        continue;
      }

      // Alternate home/away on the fixed anchor and odd rounds for balanced Radiant/Dire sides.
      const swapSides = i === 0 ? roundIdx % 2 === 1 : (roundIdx + i) % 2 === 1;
      const teamAId = swapSides ? right : left;
      const teamBId = swapSides ? left : right;

      generated.push({
        stage: "GROUP_STAGE",
        bracketSlot: `RR_R${roundNumber}_M${matchInRound}`,
        roundNumber,
        matchOrder: globalMatchOrder++,
        bestOf,
        teamAId,
        teamBId,
        status: "READY",
      });
      matchInRound++;
    }

    // Standard circle rotation: move last element to the front of rotating slice.
    const last = rotating[rotating.length - 1]!;
    rotating = [last, ...rotating.slice(0, rotating.length - 1)];
  }

  return generated;
}

/**
 * Validates match scores, kills, and walkover rules strictly against bestOf and stage.
 */
export function validateMatchScore(
  input: ScoreValidationInput,
): ScoreValidationResult {
  const {
    bestOf,
    stage,
    scoreTeamA,
    scoreTeamB,
    killsTeamA,
    killsTeamB,
    isWalkover,
    teamAId,
    teamBId,
  } = input;

  if (
    !Number.isInteger(killsTeamA) ||
    !Number.isInteger(killsTeamB) ||
    killsTeamA < 0 ||
    killsTeamB < 0
  ) {
    return {
      ok: false,
      code: "INVALID_KILLS",
      error: "Kills devem ser números inteiros maiores ou iguais a zero.",
    };
  }

  if (isWalkover && (killsTeamA !== 0 || killsTeamB !== 0)) {
    return {
      ok: false,
      code: "WALKOVER_KILLS_MUST_BE_ZERO",
      error:
        "Partidas finalizadas por W.O. exigem killsTeamA = 0 e killsTeamB = 0.",
    };
  }

  if (!Number.isInteger(scoreTeamA) || !Number.isInteger(scoreTeamB)) {
    return {
      ok: false,
      code: "INVALID_SCORE",
      error: "Placares devem ser números inteiros.",
    };
  }

  if (bestOf === 2) {
    if (stage !== "GROUP_STAGE") {
      return {
        ok: false,
        code: "INVALID_BEST_OF_STAGE",
        error: "Séries Md2 são permitidas apenas na fase de grupos.",
      };
    }

    const isTwoZero =
      (scoreTeamA === 2 && scoreTeamB === 0) ||
      (scoreTeamA === 0 && scoreTeamB === 2);
    const isDraw = scoreTeamA === 1 && scoreTeamB === 1;

    if (isWalkover && isDraw) {
      return {
        ok: false,
        code: "INVALID_SCORE",
        error: "Empate 1-1 não é permitido em partidas W.O.",
      };
    }

    if (!isTwoZero && !isDraw) {
      return {
        ok: false,
        code: "INVALID_SCORE",
        error: "Placar inválido para série Md2 (use 2-0, 1-1 ou 0-2).",
      };
    }

    if (isDraw) {
      return { ok: true, winnerTeamId: null, loserTeamId: null };
    }
    return scoreTeamA > scoreTeamB
      ? { ok: true, winnerTeamId: teamAId, loserTeamId: teamBId }
      : { ok: true, winnerTeamId: teamBId, loserTeamId: teamAId };
  }

  const winsNeeded = Math.ceil(bestOf / 2);

  if (isWalkover) {
    const validWo =
      (scoreTeamA === winsNeeded && scoreTeamB === 0) ||
      (scoreTeamB === winsNeeded && scoreTeamA === 0);
    if (!validWo) {
      return {
        ok: false,
        code: "INVALID_SCORE",
        error: `Placar inválido para W.O. em Md${bestOf} (use ${winsNeeded}-0 ou 0-${winsNeeded}).`,
      };
    }
  } else {
    const aWon =
      scoreTeamA === winsNeeded && scoreTeamB >= 0 && scoreTeamB < winsNeeded;
    const bWon =
      scoreTeamB === winsNeeded && scoreTeamA >= 0 && scoreTeamA < winsNeeded;
    if (!aWon && !bWon) {
      return {
        ok: false,
        code: "INVALID_SCORE",
        error: `Placar inválido para série Md${bestOf}.`,
      };
    }
  }

  return scoreTeamA > scoreTeamB
    ? { ok: true, winnerTeamId: teamAId, loserTeamId: teamBId }
    : { ok: true, winnerTeamId: teamBId, loserTeamId: teamAId };
}

interface TeamStatsMutable {
  teamId: string;
  teamName: string;
  teamTag: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  totalKills: number;
  tiebreakerNote: TiebreakerNote;
}

function getFinishedGroupMatches(matches: ReadonlyArray<MatchDTO>): MatchDTO[] {
  return matches.filter(
    (m) =>
      m.stage === "GROUP_STAGE" &&
      m.status === "FINISHED" &&
      m.teamAId &&
      m.teamBId,
  );
}

function resolvePairHeadToHead(
  aId: string,
  bId: string,
  finishedMatches: ReadonlyArray<MatchDTO>,
): number {
  let pointsA = 0;
  let pointsB = 0;
  let winsA = 0;
  let winsB = 0;

  for (const m of finishedMatches) {
    const involvesPair =
      (m.teamAId === aId && m.teamBId === bId) ||
      (m.teamAId === bId && m.teamBId === aId);
    if (!involvesPair) continue;

    if (m.winnerTeamId === aId) {
      pointsA += 3;
      winsA += 1;
    } else if (m.winnerTeamId === bId) {
      pointsB += 3;
      winsB += 1;
    } else if (m.winnerTeamId === null) {
      pointsA += 1;
      pointsB += 1;
    }
  }

  if (pointsA !== pointsB) return pointsB - pointsA;
  if (winsA !== winsB) return winsB - winsA;
  return 0;
}

function groupByKey<T>(items: T[], getKey: (item: T) => string): T[][] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    const list = buckets.get(key);
    if (list) {
      list.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }
  return Array.from(buckets.values());
}

/**
 * Computes Group Stage standings and applies strict tiebreaking:
 * 1) Points & Wins -> 2) Head-to-Head / Mini-table -> 3) Total Kills -> 4) Unresolved Tie.
 */
export function computeGroupStandings(
  teams: ReadonlyArray<StandingTeamInput>,
  matches: ReadonlyArray<MatchDTO>,
): { standings: GroupStandingRowDTO[]; hasUnresolvedTie: boolean } {
  const statsMap = new Map<string, TeamStatsMutable>();
  for (const team of teams) {
    statsMap.set(team.id, {
      teamId: team.id,
      teamName: team.name,
      teamTag: team.tag,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      totalKills: 0,
      tiebreakerNote: "POINTS",
    });
  }

  const finishedMatches = getFinishedGroupMatches(matches);
  for (const match of finishedMatches) {
    const teamA = match.teamAId ? statsMap.get(match.teamAId) : undefined;
    const teamB = match.teamBId ? statsMap.get(match.teamBId) : undefined;
    if (!teamA || !teamB) continue;

    teamA.played += 1;
    teamB.played += 1;

    const killsA = match.isWalkover ? 0 : match.killsTeamA;
    const killsB = match.isWalkover ? 0 : match.killsTeamB;
    teamA.totalKills += killsA;
    teamB.totalKills += killsB;

    if (match.winnerTeamId === teamA.teamId) {
      teamA.wins += 1;
      teamA.points += 3;
      teamB.losses += 1;
    } else if (match.winnerTeamId === teamB.teamId) {
      teamB.wins += 1;
      teamB.points += 3;
      teamA.losses += 1;
    } else {
      teamA.draws += 1;
      teamB.draws += 1;
      teamA.points += 1;
      teamB.points += 1;
    }
  }

  const allStats = Array.from(statsMap.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.teamName.localeCompare(b.teamName);
  });

  let hasUnresolvedTie = false;
  const resolvedOrder: TeamStatsMutable[] = [];

  const resolveByKillsAndMarkUnresolved = (subgroup: TeamStatsMutable[]) => {
    const sorted = [...subgroup].sort((a, b) => {
      if (b.totalKills !== a.totalKills) return b.totalKills - a.totalKills;
      return a.teamName.localeCompare(b.teamName);
    });
    const killBuckets = groupByKey(sorted, (t) => String(t.totalKills));
    for (const kb of killBuckets) {
      if (kb.length === 1) {
        kb[0]!.tiebreakerNote = "TOTAL_KILLS";
        resolvedOrder.push(kb[0]!);
      } else {
        hasUnresolvedTie = true;
        for (const item of kb) {
          item.tiebreakerNote = "UNRESOLVED_TIE";
          resolvedOrder.push(item);
        }
      }
    }
  };

  const primaryBuckets = groupByKey(allStats, (t) => `${t.points}:${t.wins}`);

  for (const bucket of primaryBuckets) {
    if (bucket.length === 1) {
      bucket[0]!.tiebreakerNote = "POINTS";
      resolvedOrder.push(bucket[0]!);
      continue;
    }

    if (bucket.length === 2) {
      const [first, second] = bucket as [TeamStatsMutable, TeamStatsMutable];
      const cmp = resolvePairHeadToHead(
        first.teamId,
        second.teamId,
        finishedMatches,
      );
      if (cmp !== 0) {
        const ordered = cmp < 0 ? [first, second] : [second, first];
        ordered[0]!.tiebreakerNote = "HEAD_TO_HEAD";
        ordered[1]!.tiebreakerNote = "HEAD_TO_HEAD";
        resolvedOrder.push(...ordered);
      } else {
        resolveByKillsAndMarkUnresolved(bucket);
      }
      continue;
    }

    // Multiple-team tie (>= 3): compute mini-table using only matches among the tied teams.
    const tiedIds = new Set(bucket.map((t) => t.teamId));
    const miniStats = new Map<string, { points: number; wins: number }>();
    for (const id of tiedIds) {
      miniStats.set(id, { points: 0, wins: 0 });
    }

    for (const m of finishedMatches) {
      if (!m.teamAId || !m.teamBId) continue;
      if (!tiedIds.has(m.teamAId) || !tiedIds.has(m.teamBId)) continue;
      const sA = miniStats.get(m.teamAId)!;
      const sB = miniStats.get(m.teamBId)!;
      if (m.winnerTeamId === m.teamAId) {
        sA.points += 3;
        sA.wins += 1;
      } else if (m.winnerTeamId === m.teamBId) {
        sB.points += 3;
        sB.wins += 1;
      } else {
        sA.points += 1;
        sB.points += 1;
      }
    }

    const sortedByMini = [...bucket].sort((a, b) => {
      const mA = miniStats.get(a.teamId)!;
      const mB = miniStats.get(b.teamId)!;
      if (mB.points !== mA.points) return mB.points - mA.points;
      if (mB.wins !== mA.wins) return mB.wins - mA.wins;
      return a.teamName.localeCompare(b.teamName);
    });

    const miniBuckets = groupByKey(sortedByMini, (t) => {
      const ms = miniStats.get(t.teamId)!;
      return `${ms.points}:${ms.wins}`;
    });

    if (miniBuckets.length === 1) {
      // Mini-table failed to break any part of the tie (e.g. circular tie). Fall through to kills.
      resolveByKillsAndMarkUnresolved(bucket);
      continue;
    }

    for (const mb of miniBuckets) {
      if (mb.length === 1) {
        mb[0]!.tiebreakerNote = "MINI_TABLE";
        resolvedOrder.push(mb[0]!);
      } else if (mb.length === 2) {
        const [first, second] = mb as [TeamStatsMutable, TeamStatsMutable];
        const cmp = resolvePairHeadToHead(
          first.teamId,
          second.teamId,
          finishedMatches,
        );
        if (cmp !== 0) {
          const ordered = cmp < 0 ? [first, second] : [second, first];
          ordered[0]!.tiebreakerNote = "HEAD_TO_HEAD";
          ordered[1]!.tiebreakerNote = "HEAD_TO_HEAD";
          resolvedOrder.push(...ordered);
        } else {
          resolveByKillsAndMarkUnresolved(mb);
        }
      } else {
        // Subgroup of >= 3 still tied in mini-table: abandon mini-table for this subgroup.
        resolveByKillsAndMarkUnresolved(mb);
      }
    }
  }

  const standings: GroupStandingRowDTO[] = resolvedOrder.map((row, idx) => ({
    rank: idx + 1,
    teamId: row.teamId,
    teamName: row.teamName,
    teamTag: row.teamTag,
    played: row.played,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    points: row.points,
    totalKills: row.totalKills,
    tiebreakerNote: row.tiebreakerNote,
  }));

  return { standings, hasUnresolvedTie };
}
