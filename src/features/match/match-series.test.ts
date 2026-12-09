import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyGamePatches,
  computeMatchResultMutation,
  computeMatchRevertMutation,
  computeSeriesScoreFromGames,
  computeSetMatchLive,
  mergeUpdatedMatches,
  planRevertGameWalkover,
  planSeriesFromGames,
  type RevertGameWalkoverSuccess,
  type SeriesApplySuccess,
  type SeriesGame,
  type SeriesState,
} from "./match-series-engine.ts";
import { computeGroupStandings } from "../tournament/standings-engine.ts";
import type { MatchDTO } from "../../types/realtime.ts";

const A = "team-a";
const B = "team-b";
const NOW = Date.parse("2026-12-12T23:30:00.000Z");
const MIN = 60_000;

function makeMatch(overrides: Partial<MatchDTO> & { id: string }): MatchDTO {
  return {
    stage: "GROUP_STAGE",
    bracketSlot: null,
    roundNumber: 1,
    matchOrder: 1,
    bestOf: 1,
    teamAId: A,
    teamBId: B,
    scoreTeamA: 0,
    scoreTeamB: 0,
    killsTeamA: 0,
    killsTeamB: 0,
    isWalkover: false,
    winnerTeamId: null,
    loserTeamId: null,
    status: "READY",
    nextWinnerMatchId: null,
    nextWinnerSlot: null,
    nextLoserMatchId: null,
    nextLoserSlot: null,
    finishedAt: null,
    botEnabled: true,
    ...overrides,
  };
}

function makeGame(
  gameNumber: number,
  overrides: Partial<SeriesGame> = {},
  matchId = "m1",
): SeriesGame {
  return {
    id: `${matchId}-g${gameNumber}`,
    matchId,
    gameNumber,
    status: "SCHEDULED",
    statusReason: null,
    scheduleMode: gameNumber === 1 ? "AT_TIME" : "AFTER_PREVIOUS",
    scheduledAt: gameNumber === 1 ? NOW - 60 * MIN : null,
    lobbyRequestedAt: null,
    botEnabled: true,
    hasLobby: false,
    winnerTeamId: null,
    isWalkover: false,
    killsTeamA: null,
    killsTeamB: null,
    endedAt: null,
    seriesAppliedAt: null,
    ...overrides,
  };
}

function played(
  gameNumber: number,
  winner: string,
  killsA: number,
  killsB: number,
  overrides: Partial<SeriesGame> = {},
): SeriesGame {
  return makeGame(gameNumber, {
    status: "FINISHED",
    winnerTeamId: winner,
    killsTeamA: killsA,
    killsTeamB: killsB,
    endedAt: NOW - 5 * MIN,
    hasLobby: true,
    ...overrides,
  });
}

function walkover(
  gameNumber: number,
  winner: string,
  overrides: Partial<SeriesGame> = {},
): SeriesGame {
  return makeGame(gameNumber, {
    status: "FINISHED",
    winnerTeamId: winner,
    isWalkover: true,
    killsTeamA: 0,
    killsTeamB: 0,
    endedAt: NOW - 5 * MIN,
    ...overrides,
  });
}

function groupState(match: MatchDTO, games: SeriesGame[]): SeriesState {
  return { tournamentStatus: "GROUP_STAGE", matches: [match], games };
}

function expectApply(
  state: SeriesState,
  matchId = "m1",
  options: { confirmCascade?: boolean } = {},
  now = NOW,
): SeriesApplySuccess {
  const res = planSeriesFromGames(state, matchId, now, options);
  assert.equal(res.ok, true, res.ok ? "" : `${res.code}: ${res.error}`);
  return res as SeriesApplySuccess;
}

/** Aplica o plano em memória, como faria o adaptador transacional. */
function commit(
  state: SeriesState,
  plan: {
    updatedMatches: MatchDTO[];
    tournamentStatus: SeriesState["tournamentStatus"];
    gamePatches: SeriesApplySuccess["gamePatches"];
  },
): SeriesState {
  return {
    tournamentStatus: plan.tournamentStatus,
    matches: mergeUpdatedMatches(state.matches, plan.updatedMatches),
    games: applyGamePatches(state.games, plan.gamePatches),
  };
}

function matchOf(state: SeriesState, id = "m1"): MatchDTO {
  const m = state.matches.find((x) => x.id === id);
  assert.ok(m, `match ${id} not found`);
  return m;
}

function gameOf(state: SeriesState, gameNumber: number, matchId = "m1") {
  const g = state.games.find(
    (x) => x.matchId === matchId && x.gameNumber === gameNumber,
  );
  assert.ok(g, `game ${gameNumber} not found`);
  return g;
}

/** Playoffs mínimos: UB1 (Md3/Md5) alimenta a GF (slot A) e a LB (slot A). */
function playoffState(
  ub1: Partial<MatchDTO>,
  gf: Partial<MatchDTO> = {},
  games: SeriesGame[] = [],
): SeriesState {
  return {
    tournamentStatus: "PLAYOFFS",
    matches: [
      makeMatch({
        id: "m1",
        stage: "UPPER_BRACKET",
        bracketSlot: "UB_R1_M1",
        bestOf: 3,
        nextWinnerMatchId: "gf",
        nextWinnerSlot: "A",
        nextLoserMatchId: "lb",
        nextLoserSlot: "A",
        ...ub1,
      }),
      makeMatch({
        id: "lb",
        stage: "LOWER_BRACKET",
        bracketSlot: "LB_R1_M1",
        matchOrder: 2,
        bestOf: 3,
        teamAId: null,
        teamBId: "team-c",
        status: "PENDING",
      }),
      makeMatch({
        id: "gf",
        stage: "GRAND_FINAL",
        bracketSlot: "GF",
        matchOrder: 3,
        bestOf: 3,
        teamAId: null,
        teamBId: "team-d",
        status: "PENDING",
        ...gf,
      }),
    ],
    games,
  };
}

// ---------------------------------------------------------------------------

describe("match-series-engine: computeSeriesScoreFromGames", () => {
  it("counts W.O. games as wins of the present team and ignores non-finished games", () => {
    const score = computeSeriesScoreFromGames({
      bestOf: 3,
      teamAId: A,
      teamBId: B,
      games: [
        walkover(1, A),
        played(2, B, 12, 25),
        makeGame(3, { status: "ERROR" }),
      ],
    });
    assert.equal(score.scoreTeamA, 1);
    assert.equal(score.scoreTeamB, 1);
    assert.equal(score.killsTeamA, 12);
    assert.equal(score.killsTeamB, 25);
    assert.equal(score.decided, false);
    assert.equal(score.seriesIsWalkover, false);
  });

  it("treats null kills as 0", () => {
    const score = computeSeriesScoreFromGames({
      bestOf: 1,
      teamAId: A,
      teamBId: B,
      games: [played(1, A, 0, 0, { killsTeamA: null, killsTeamB: null })],
    });
    assert.equal(score.killsTeamA, 0);
    assert.equal(score.killsTeamB, 0);
    assert.equal(score.decided, true);
  });
});

describe("match-series-engine: applySeriesFromGames — Md1 / Md2", () => {
  it("Md1 played: series finished 1–0 with the game's kills", () => {
    const state = groupState(makeMatch({ id: "m1" }), [played(1, A, 30, 18)]);
    const plan = expectApply(state);
    assert.equal(plan.kind, "RESULT_APPLIED");
    const after = matchOf(commit(state, plan));
    assert.equal(after.status, "FINISHED");
    assert.equal(after.scoreTeamA, 1);
    assert.equal(after.scoreTeamB, 0);
    assert.equal(after.killsTeamA, 30);
    assert.equal(after.killsTeamB, 18);
    assert.equal(after.isWalkover, false);
    assert.equal(after.winnerTeamId, A);
    assert.equal(after.finishedAt, NOW);
    assert.deepEqual(
      plan.gamePatches.find((p) => p.gameId === "m1-g1")?.seriesAppliedAt,
      NOW,
    );
  });

  it("Md1 W.O.: series 1–0, is_walkover = true, kills 0", () => {
    const state = groupState(makeMatch({ id: "m1" }), [walkover(1, B)]);
    const after = matchOf(commit(state, expectApply(state)));
    assert.equal(after.scoreTeamA, 0);
    assert.equal(after.scoreTeamB, 1);
    assert.equal(after.isWalkover, true);
    assert.equal(after.killsTeamA, 0);
    assert.equal(after.killsTeamB, 0);
    assert.equal(after.winnerTeamId, B);
  });

  it("Md2 1–1 played: decided as a draw (no winner)", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 2 }), [
      played(1, A, 20, 10),
      played(2, B, 15, 22),
    ]);
    const after = matchOf(commit(state, expectApply(state)));
    assert.equal(after.status, "FINISHED");
    assert.equal(after.scoreTeamA, 1);
    assert.equal(after.scoreTeamB, 1);
    assert.equal(after.winnerTeamId, null);
    assert.equal(after.killsTeamA, 35);
    assert.equal(after.killsTeamB, 32);
  });

  it("Md2 with W.O. for opposite teams: 1–1 and is_walkover = false", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 2 }), [
      walkover(1, A),
      walkover(2, B),
    ]);
    const after = matchOf(commit(state, expectApply(state)));
    assert.equal(after.status, "FINISHED");
    assert.equal(after.scoreTeamA, 1);
    assert.equal(after.scoreTeamB, 1);
    assert.equal(after.isWalkover, false);
    assert.equal(after.killsTeamA, 0);
    assert.equal(after.killsTeamB, 0);
  });

  it("Md2 after game 1 only: series stays live 1–0 and game 2 is activated", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 2 }), [
      played(1, A, 20, 10),
      makeGame(2),
    ]);
    const plan = expectApply(state);
    assert.equal(plan.kind, "IN_PROGRESS");
    const next = commit(state, plan);
    assert.equal(matchOf(next).status, "LIVE");
    assert.equal(gameOf(next, 2).lobbyRequestedAt, NOW);
  });
});

describe("match-series-engine: applySeriesFromGames — Md3 / Md5", () => {
  it("Md3 2–0 played: game 3 becomes CANCELLED (NOT_NEEDED)", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, A, 20, 10),
      played(2, A, 25, 12),
      makeGame(3, {
        scheduleMode: "AT_TIME",
        scheduledAt: NOW + 24 * 60 * MIN,
      }),
    ]);
    const plan = expectApply(state);
    const next = commit(state, plan);
    assert.equal(matchOf(next).status, "FINISHED");
    assert.equal(matchOf(next).scoreTeamA, 2);
    assert.equal(matchOf(next).scoreTeamB, 0);
    assert.equal(gameOf(next, 3).status, "CANCELLED");
    assert.equal(gameOf(next, 3).statusReason, "NOT_NEEDED");
    // Modo e horário preservados para uma eventual reabertura.
    assert.equal(gameOf(next, 3).scheduleMode, "AT_TIME");
    assert.equal(gameOf(next, 3).scheduledAt, NOW + 24 * 60 * MIN);
    assert.equal(plan.commands.length, 0);
  });

  it("Md3 decided with an open lobby on a later game enqueues CANCEL", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, A, 20, 10),
      played(2, A, 25, 12),
      makeGame(3, { status: "WAITING_PLAYERS", hasLobby: true }),
    ]);
    const plan = expectApply(state);
    assert.deepEqual(plan.commands, [{ gameId: "m1-g3", command: "CANCEL" }]);
    assert.equal(gameOf(commit(state, plan), 3).statusReason, "NOT_NEEDED");
  });

  it("Md3 2–1: finished with summed kills", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, A, 20, 10),
      played(2, B, 11, 30),
      played(3, A, 28, 27),
    ]);
    const after = matchOf(commit(state, expectApply(state)));
    assert.equal(after.scoreTeamA, 2);
    assert.equal(after.scoreTeamB, 1);
    assert.equal(after.killsTeamA, 59);
    assert.equal(after.killsTeamB, 67);
    assert.equal(after.winnerTeamId, A);
    assert.equal(after.isWalkover, false);
  });

  it("Md3 W.O. on game 2: 1–1 live and game 3 AFTER_PREVIOUS activated immediately", () => {
    const g2End = NOW - 2 * MIN;
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, B, 10, 20),
      walkover(2, A, { endedAt: g2End }),
      makeGame(3),
    ]);
    const plan = expectApply(state);
    assert.equal(plan.kind, "IN_PROGRESS");
    assert.equal(plan.nextGameId, "m1-g3");
    assert.equal(plan.wakeBot, true);
    const next = commit(state, plan);
    const m = matchOf(next);
    assert.equal(m.status, "LIVE");
    assert.equal(m.scoreTeamA, 1);
    assert.equal(m.scoreTeamB, 1);
    assert.equal(m.winnerTeamId, null);
    assert.equal(m.killsTeamA, 10);
    assert.equal(m.killsTeamB, 20);
    assert.equal(gameOf(next, 3).scheduledAt, g2End);
    assert.equal(gameOf(next, 3).lobbyRequestedAt, NOW);
  });

  it("Md3 W.O. on game 2: game 3 AT_TIME in the future is left untouched", () => {
    const g3At = NOW + 24 * 60 * MIN;
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, B, 10, 20),
      walkover(2, A),
      makeGame(3, { scheduleMode: "AT_TIME", scheduledAt: g3At }),
    ]);
    const plan = expectApply(state);
    assert.equal(plan.nextGameId, null);
    const g3 = gameOf(commit(state, plan), 3);
    assert.equal(g3.status, "SCHEDULED");
    assert.equal(g3.scheduledAt, g3At);
    assert.equal(g3.lobbyRequestedAt, null);
  });

  it("Md3 W.O. on game 2: game 3 AT_TIME already past → immediate + SCHEDULE_PASSED", () => {
    const g3At = NOW - 10 * MIN;
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, B, 10, 20),
      walkover(2, A),
      makeGame(3, { scheduleMode: "AT_TIME", scheduledAt: g3At }),
    ]);
    const plan = expectApply(state);
    assert.equal(plan.nextGameId, "m1-g3");
    assert.equal(plan.schedulePassedGameId, "m1-g3");
    const g3 = gameOf(commit(state, plan), 3);
    assert.equal(g3.scheduledAt, g3At, "official time is preserved");
    assert.equal(g3.lobbyRequestedAt, NOW);
    assert.equal(g3.statusReason, "SCHEDULE_PASSED");
  });

  it("Md3 W.O. on games 1 and 2 for the same team: 2–0 and is_walkover = true", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      walkover(1, A),
      walkover(2, A),
      makeGame(3),
    ]);
    const next = commit(state, expectApply(state));
    const m = matchOf(next);
    assert.equal(m.scoreTeamA, 2);
    assert.equal(m.scoreTeamB, 0);
    assert.equal(m.isWalkover, true);
    assert.equal(m.killsTeamA, 0);
    assert.equal(m.killsTeamB, 0);
    assert.equal(gameOf(next, 3).statusReason, "NOT_NEEDED");
  });

  it("Md3 W.O. + played game: is_walkover = false and kills = sum of played games", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      walkover(1, A),
      played(2, A, 33, 21),
      makeGame(3),
    ]);
    const m = matchOf(commit(state, expectApply(state)));
    assert.equal(m.scoreTeamA, 2);
    assert.equal(m.scoreTeamB, 0);
    assert.equal(m.isWalkover, false);
    assert.equal(m.killsTeamA, 33);
    assert.equal(m.killsTeamB, 21);
  });

  it("Md3 2–1 made only of W.O.s is not a series W.O.", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      walkover(1, A),
      walkover(2, B),
      walkover(3, A),
    ]);
    const m = matchOf(commit(state, expectApply(state)));
    assert.equal(m.scoreTeamA, 2);
    assert.equal(m.scoreTeamB, 1);
    assert.equal(m.isWalkover, false);
  });

  it("Md5 3–2 in the playoffs: finished and the cascade advances winner/loser", () => {
    const state = playoffState({ bestOf: 5 }, {}, [
      played(1, A, 10, 5),
      played(2, B, 6, 11),
      played(3, A, 9, 9),
      played(4, B, 4, 12),
      played(5, A, 20, 1),
    ]);
    const plan = expectApply(state);
    assert.equal(plan.writesTournamentStatus, true);
    assert.equal(plan.tournamentStatus, "PLAYOFFS");
    const next = commit(state, plan);
    const m = matchOf(next);
    assert.equal(m.scoreTeamA, 3);
    assert.equal(m.scoreTeamB, 2);
    assert.equal(m.killsTeamA, 49);
    assert.equal(m.killsTeamB, 38);
    assert.equal(matchOf(next, "gf").teamAId, A);
    assert.equal(matchOf(next, "gf").status, "READY");
    assert.equal(matchOf(next, "lb").teamAId, B);
  });

  it("is idempotent: re-applying the committed state changes nothing in the series", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, A, 20, 10),
      played(2, A, 25, 12),
      makeGame(3),
    ]);
    const once = commit(state, expectApply(state));
    const again = expectApply(once);
    assert.equal(again.kind, "KILLS_UPDATED");
    assert.equal(again.seriesChanged, false);
    assert.equal(again.updatedMatches.length, 0);
    assert.equal(again.commands.length, 0);
    assert.deepEqual(
      commit(once, again).games.map((g) => g.status),
      ["FINISHED", "FINISHED", "CANCELLED"],
    );
  });

  it("in-progress series is idempotent too (activation happens once)", () => {
    const state = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, A, 20, 10),
      makeGame(2),
      makeGame(3),
    ]);
    const once = commit(state, expectApply(state));
    const again = expectApply(once, "m1", {}, NOW + 5 * MIN);
    assert.equal(again.seriesChanged, false);
    assert.equal(again.nextGameId, null);
    assert.equal(gameOf(commit(once, again), 2).lobbyRequestedAt, NOW);
  });
});

describe("match-series-engine: finished series (late kills / conflicts)", () => {
  it("late kills on an already finished playoff series update only kills (no cascade)", () => {
    const base = playoffState({}, {}, [
      played(1, A, 0, 0, { killsTeamA: null, killsTeamB: null }),
      played(2, A, 0, 0, { killsTeamA: null, killsTeamB: null }),
      makeGame(3),
    ]);
    const finished = commit(base, expectApply(base));
    // GF já começou: qualquer cascata exigiria confirmação.
    const withGfLive: SeriesState = {
      ...finished,
      matches: finished.matches.map((m) =>
        m.id === "gf" ? { ...m, status: "LIVE", scoreTeamA: 1 } : m,
      ),
      games: finished.games.map((g) =>
        g.gameNumber === 1
          ? { ...g, killsTeamA: 31, killsTeamB: 17 }
          : g.gameNumber === 2
            ? { ...g, killsTeamA: 22, killsTeamB: 9 }
            : g,
      ),
    };
    const plan = expectApply(withGfLive);
    assert.equal(plan.kind, "KILLS_UPDATED");
    assert.equal(plan.writesTournamentStatus, false);
    assert.deepEqual(
      plan.updatedMatches.map((m) => m.id),
      ["m1"],
    );
    const m = matchOf(commit(withGfLive, plan));
    assert.equal(m.killsTeamA, 53);
    assert.equal(m.killsTeamB, 26);
    assert.equal(m.finishedAt, matchOf(finished).finishedAt);
  });

  it("returns CASCADE_CONFLICT when games now disagree with a finished series; confirmCascade applies the correction", () => {
    const base = playoffState({}, {}, [
      played(1, A, 10, 5),
      played(2, A, 12, 4),
      makeGame(3),
    ]);
    const finished = commit(base, expectApply(base));
    assert.equal(matchOf(finished, "gf").teamAId, A);

    // Admin corrige: B venceu os dois jogos.
    const corrected: SeriesState = {
      ...finished,
      games: finished.games.map((g) =>
        g.gameNumber <= 2 ? { ...g, winnerTeamId: B } : g,
      ),
    };
    const conflict = planSeriesFromGames(corrected, "m1", NOW + MIN);
    assert.equal(conflict.ok, false);
    assert.equal(!conflict.ok && conflict.code, "CASCADE_CONFLICT");

    const fixed = expectApply(corrected, "m1", { confirmCascade: true });
    const next = commit(corrected, fixed);
    assert.equal(matchOf(next).winnerTeamId, B);
    assert.equal(matchOf(next, "gf").teamAId, B);
    assert.equal(matchOf(next, "lb").teamAId, A);
  });

  it("a manually finished series is not overwritten by undecided games", () => {
    const state = groupState(
      makeMatch({
        id: "m1",
        bestOf: 3,
        status: "FINISHED",
        scoreTeamA: 2,
        scoreTeamB: 0,
        winnerTeamId: A,
        loserTeamId: B,
      }),
      [played(1, B, 5, 9), makeGame(2), makeGame(3)],
    );
    const plan = expectApply(state);
    assert.equal(plan.kind, "MATCH_FINISHED_EXTERNALLY");
    assert.equal(plan.updatedMatches.length, 0);
  });

  it("series finished by games that becomes undecided (Md3 2–0 → 1–1): CASCADE_CONFLICT, confirm reopens it", () => {
    const g3At = NOW + 24 * 60 * MIN;
    const base = playoffState({}, {}, [
      played(1, A, 10, 5),
      played(2, A, 12, 4),
      makeGame(3, { scheduleMode: "AT_TIME", scheduledAt: g3At }),
    ]);
    const finished = commit(base, expectApply(base));
    assert.equal(matchOf(finished).status, "FINISHED");
    assert.equal(gameOf(finished, 3).statusReason, "NOT_NEEDED");
    assert.equal(matchOf(finished, "gf").teamAId, A);

    // "Corrigir resultado": o jogo 1 foi do B → 1–1, série indefinida.
    const corrected: SeriesState = {
      ...finished,
      games: finished.games.map((g) =>
        g.gameNumber === 1 ? { ...g, winnerTeamId: B } : g,
      ),
    };
    const conflict = planSeriesFromGames(corrected, "m1", NOW + MIN);
    assert.equal(!conflict.ok && conflict.code, "CASCADE_CONFLICT");

    const plan = expectApply(
      corrected,
      "m1",
      { confirmCascade: true },
      NOW + MIN,
    );
    assert.equal(plan.kind, "SERIES_REOPENED");
    assert.equal(plan.seriesChanged, true);
    assert.equal(plan.writesTournamentStatus, true);
    const next = commit(corrected, plan);
    const m = matchOf(next);
    assert.equal(m.status, "LIVE");
    assert.equal(m.scoreTeamA, 1);
    assert.equal(m.scoreTeamB, 1);
    assert.equal(m.winnerTeamId, null);
    assert.equal(m.finishedAt, null);
    // Cascada desfeita.
    assert.equal(matchOf(next, "gf").teamAId, null);
    assert.equal(matchOf(next, "lb").teamAId, null);
    // Jogo 3 volta de NOT_NEEDED, com modo/horário preservados.
    const g3 = gameOf(next, 3);
    assert.equal(g3.status, "SCHEDULED");
    assert.equal(g3.statusReason, null);
    assert.equal(g3.scheduleMode, "AT_TIME");
    assert.equal(g3.scheduledAt, g3At);

    // Idempotente: reaplicar não reabre de novo nem gera conflito.
    const again = expectApply(next, "m1", {}, NOW + 2 * MIN);
    assert.equal(again.seriesChanged, false);
  });

  it("group series finished by games reopened by a correction: confirm activates the AFTER_PREVIOUS game 3", () => {
    const base = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, A, 10, 5),
      played(2, A, 12, 4),
      makeGame(3),
    ]);
    const finished = commit(base, expectApply(base));
    const corrected: SeriesState = {
      ...finished,
      games: finished.games.map((g) =>
        g.gameNumber === 2 ? { ...g, winnerTeamId: B } : g,
      ),
    };
    assert.equal(
      (() => {
        const r = planSeriesFromGames(corrected, "m1", NOW + MIN);
        return !r.ok && r.code;
      })(),
      "CASCADE_CONFLICT",
    );
    const plan = expectApply(
      corrected,
      "m1",
      { confirmCascade: true },
      NOW + MIN,
    );
    const next = commit(corrected, plan);
    assert.equal(matchOf(next).status, "LIVE");
    assert.equal(gameOf(next, 3).status, "SCHEDULED");
    assert.equal(gameOf(next, 3).lobbyRequestedAt, NOW + MIN);
    assert.equal(plan.nextGameId, "m1-g3");
  });

  it("a manual result (MANUAL_RESULT) keeps precedence even after games were applied", () => {
    const state = groupState(
      makeMatch({
        id: "m1",
        bestOf: 3,
        status: "FINISHED",
        scoreTeamA: 2,
        scoreTeamB: 0,
        winnerTeamId: A,
        loserTeamId: B,
      }),
      [
        played(1, B, 5, 9, { seriesAppliedAt: NOW - 10 * MIN }),
        makeGame(2, { status: "CANCELLED", statusReason: "MANUAL_RESULT" }),
        makeGame(3, { status: "CANCELLED", statusReason: "MANUAL_RESULT" }),
      ],
    );
    const plan = expectApply(state);
    assert.equal(plan.kind, "MATCH_FINISHED_EXTERNALLY");
    assert.equal(plan.updatedMatches.length, 0);
  });

  it("refuses group-stage writes once the tournament moved to playoffs", () => {
    const state: SeriesState = {
      tournamentStatus: "PLAYOFFS",
      matches: [makeMatch({ id: "m1" })],
      games: [played(1, A, 1, 0)],
    };
    const res = planSeriesFromGames(state, "m1", NOW);
    assert.equal(!res.ok && res.code, "INVALID_TOURNAMENT_PHASE");
  });
});

describe("match-series-engine: revertGameWalkover (Desfazer W.O.)", () => {
  function expectRevert(
    state: SeriesState,
    gameId: string,
    mode: "REPLAY" | "VOID",
    confirmCascade = false,
  ): RevertGameWalkoverSuccess {
    const res = planRevertGameWalkover(
      state,
      { gameId, mode, confirmCascade },
      NOW + MIN,
    );
    assert.equal(res.ok, true, res.ok ? "" : `${res.code}: ${res.error}`);
    return res as RevertGameWalkoverSuccess;
  }

  it("reopening the series brings game 3 back from NOT_NEEDED to SCHEDULED with mode/time preserved", () => {
    const g3At = NOW + 24 * 60 * MIN;
    const base = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      walkover(1, A),
      walkover(2, A),
      makeGame(3, { scheduleMode: "AT_TIME", scheduledAt: g3At }),
    ]);
    const finished = commit(base, expectApply(base));
    assert.equal(gameOf(finished, 3).statusReason, "NOT_NEEDED");
    assert.equal(matchOf(finished).isWalkover, true);

    const plan = expectRevert(finished, "m1-g2", "REPLAY");
    assert.equal(plan.seriesReverted, true);
    const next = commit(finished, plan);
    const m = matchOf(next);
    assert.equal(m.status, "LIVE");
    assert.equal(m.scoreTeamA, 1);
    assert.equal(m.scoreTeamB, 0);
    assert.equal(m.isWalkover, false);
    assert.equal(m.winnerTeamId, null);

    const g2 = gameOf(next, 2);
    assert.equal(g2.status, "SCHEDULED");
    assert.equal(g2.isWalkover, false);
    assert.equal(g2.winnerTeamId, null);
    assert.equal(g2.lobbyRequestedAt, NOW + MIN);

    const g3 = gameOf(next, 3);
    assert.equal(g3.status, "SCHEDULED");
    assert.equal(g3.statusReason, null);
    assert.equal(g3.scheduleMode, "AT_TIME");
    assert.equal(g3.scheduledAt, g3At);
    assert.equal(plan.wakeBot, true);
  });

  it("series in progress, REPLAY: game back to SCHEDULED with immediate lobby; activation of game 2 undone", () => {
    const base = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      walkover(1, A),
      makeGame(2),
      makeGame(3),
    ]);
    const live = commit(base, expectApply(base));
    assert.equal(gameOf(live, 2).lobbyRequestedAt, NOW);

    const next = commit(live, expectRevert(live, "m1-g1", "REPLAY"));
    const m = matchOf(next);
    assert.equal(m.status, "READY", "no finished game left");
    assert.equal(m.scoreTeamA, 0);
    assert.equal(gameOf(next, 1).status, "SCHEDULED");
    assert.equal(gameOf(next, 1).lobbyRequestedAt, NOW + MIN);
    assert.equal(gameOf(next, 2).status, "SCHEDULED");
    assert.equal(gameOf(next, 2).scheduledAt, null);
    assert.equal(gameOf(next, 2).lobbyRequestedAt, null);
  });

  it("series in progress, VOID: game becomes CANCELLED (WALKOVER_REVERTED)", () => {
    const base = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      played(1, B, 9, 14),
      walkover(2, A),
      makeGame(3),
    ]);
    const live = commit(base, expectApply(base));
    const plan = expectRevert(live, "m1-g2", "VOID");
    assert.equal(plan.wakeBot, false);
    const next = commit(live, plan);
    assert.equal(gameOf(next, 2).status, "CANCELLED");
    assert.equal(gameOf(next, 2).statusReason, "WALKOVER_REVERTED");
    const m = matchOf(next);
    assert.equal(m.status, "LIVE");
    assert.equal(m.scoreTeamA, 0);
    assert.equal(m.scoreTeamB, 1);
    // Jogo 3 não é ativado: o jogo 2 não está finalizado.
    assert.equal(gameOf(next, 3).lobbyRequestedAt, null);
  });

  it("finished group series (Md1 W.O.): reverted to READY with zeroed score", () => {
    const base = groupState(makeMatch({ id: "m1" }), [walkover(1, A)]);
    const finished = commit(base, expectApply(base));
    assert.equal(matchOf(finished).status, "FINISHED");
    const next = commit(finished, expectRevert(finished, "m1-g1", "REPLAY"));
    const m = matchOf(next);
    assert.equal(m.status, "READY");
    assert.equal(m.scoreTeamA, 0);
    assert.equal(m.isWalkover, false);
    assert.equal(m.winnerTeamId, null);
    assert.equal(m.finishedAt, null);
  });

  it("playoffs with a started downstream match: requires confirmCascade, then clears the cascade", () => {
    const base = playoffState({}, {}, [
      walkover(1, A),
      walkover(2, A),
      makeGame(3),
    ]);
    const finished = commit(base, expectApply(base));
    const gfStarted: SeriesState = {
      ...finished,
      matches: finished.matches.map((m) =>
        m.id === "gf" ? { ...m, status: "LIVE" } : m,
      ),
    };

    const blocked = planRevertGameWalkover(
      gfStarted,
      { gameId: "m1-g2", mode: "REPLAY", confirmCascade: false },
      NOW + MIN,
    );
    assert.equal(blocked.ok, false);
    assert.equal(!blocked.ok && blocked.code, "CASCADE_CONFIRMATION_REQUIRED");
    assert.deepEqual(!blocked.ok && blocked.impactedBracketSlots, ["GF"]);

    const plan = expectRevert(gfStarted, "m1-g2", "REPLAY", true);
    assert.equal(plan.writesTournamentStatus, true);
    const next = commit(gfStarted, plan);
    assert.equal(matchOf(next).status, "LIVE");
    assert.equal(matchOf(next).scoreTeamA, 1);
    assert.equal(matchOf(next, "gf").teamAId, null);
    assert.equal(matchOf(next, "gf").status, "PENDING");
    assert.equal(matchOf(next, "lb").teamAId, null);
  });

  it("playoffs without started downstream matches: no confirmation needed", () => {
    const base = playoffState({}, {}, [
      walkover(1, A),
      walkover(2, A),
      makeGame(3),
    ]);
    const finished = commit(base, expectApply(base));
    const next = commit(finished, expectRevert(finished, "m1-g2", "VOID"));
    assert.equal(matchOf(next).status, "LIVE");
    assert.equal(matchOf(next, "gf").teamAId, null);
  });

  it("LATER_GAMES_STARTED when a later game is in progress or finished", () => {
    for (const status of ["IN_PROGRESS", "RESULT_PENDING"] as const) {
      const state = groupState(
        makeMatch({ id: "m1", bestOf: 3, status: "LIVE" }),
        [walkover(1, A), makeGame(2, { status }), makeGame(3)],
      );
      const res = planRevertGameWalkover(
        state,
        { gameId: "m1-g1", mode: "REPLAY", confirmCascade: false },
        NOW,
      );
      assert.equal(!res.ok && res.code, "LATER_GAMES_STARTED", status);
    }
    const finishedLater = groupState(
      makeMatch({ id: "m1", bestOf: 3, status: "LIVE" }),
      [walkover(1, A), played(2, B, 1, 2), makeGame(3)],
    );
    const res = planRevertGameWalkover(
      finishedLater,
      { gameId: "m1-g1", mode: "VOID", confirmCascade: false },
      NOW,
    );
    assert.equal(!res.ok && res.code, "LATER_GAMES_STARTED");
  });

  it("later game with an open lobby is SUPERSEDED (CANCEL) and only reopens when the reverted game finishes again", () => {
    const base = groupState(makeMatch({ id: "m1", bestOf: 3 }), [
      walkover(1, A),
      makeGame(2, { status: "WAITING_PLAYERS", hasLobby: true }),
      makeGame(3),
    ]);
    const live = commit(base, expectApply(base));
    const plan = expectRevert(live, "m1-g1", "REPLAY");
    assert.deepEqual(plan.commands, [{ gameId: "m1-g2", command: "CANCEL" }]);
    const reverted = commit(live, plan);
    assert.equal(gameOf(reverted, 2).status, "CANCELLED");
    assert.equal(gameOf(reverted, 2).statusReason, "SUPERSEDED");

    // Jogo 1 é rejogado e termina: o jogo 2 volta e é ativado na hora.
    const replayed: SeriesState = {
      ...reverted,
      games: reverted.games.map((g) =>
        g.gameNumber === 1
          ? {
              ...g,
              status: "FINISHED",
              winnerTeamId: B,
              killsTeamA: 8,
              killsTeamB: 19,
              endedAt: NOW + 50 * MIN,
            }
          : g,
      ),
    };
    const after = expectApply(replayed, "m1", {}, NOW + 51 * MIN);
    assert.equal(after.nextGameId, "m1-g2");
    const g2 = gameOf(commit(replayed, after), 2);
    assert.equal(g2.status, "SCHEDULED");
    assert.equal(g2.hasLobby, false);
    assert.equal(g2.scheduledAt, NOW + 50 * MIN);
    assert.equal(g2.lobbyRequestedAt, NOW + 51 * MIN);
  });

  it("rejects games that are not finished by W.O.", () => {
    const state = groupState(makeMatch({ id: "m1" }), [played(1, A, 3, 1)]);
    const res = planRevertGameWalkover(
      state,
      { gameId: "m1-g1", mode: "REPLAY", confirmCascade: false },
      NOW,
    );
    assert.equal(!res.ok && res.code, "GAME_NOT_WALKOVER");
  });
});

describe("match-series-engine: standings with games", () => {
  it("totalKills only counts played games (W.O. games contribute 0)", () => {
    const teams = [
      { id: A, name: "Alpha", tag: "ALP" },
      { id: B, name: "Bravo", tag: "BRV" },
      { id: "team-c", name: "Charlie", tag: "CHA" },
    ];
    let state: SeriesState = {
      tournamentStatus: "GROUP_STAGE",
      matches: [
        makeMatch({ id: "m1", bestOf: 3 }),
        makeMatch({ id: "m2", teamAId: A, teamBId: "team-c", matchOrder: 2 }),
      ],
      games: [
        walkover(1, A),
        played(2, A, 30, 12),
        makeGame(3),
        { ...walkover(1, A), id: "m2-g1", matchId: "m2" },
      ],
    };
    state = commit(state, expectApply(state, "m1"));
    state = commit(state, expectApply(state, "m2"));

    const { standings } = computeGroupStandings(teams, state.matches);
    const alpha = standings.find((r) => r.teamId === A);
    const bravo = standings.find((r) => r.teamId === B);
    assert.equal(alpha?.wins, 2);
    assert.equal(alpha?.totalKills, 30);
    assert.equal(bravo?.totalKills, 12);
    assert.equal(matchOf(state, "m2").isWalkover, true);
  });
});

describe("match-series-engine: extracted series mutations keep current behavior", () => {
  it("computeMatchResultMutation forces kills to 0 on W.O. and validates the score", () => {
    const matches = [makeMatch({ id: "m1", bestOf: 3 })];
    const wo = computeMatchResultMutation(
      "GROUP_STAGE",
      matches,
      {
        matchId: "m1",
        scoreTeamA: 2,
        scoreTeamB: 0,
        killsTeamA: 10,
        killsTeamB: 3,
        isWalkover: true,
        confirmCascade: false,
      },
      NOW,
    );
    assert.equal(wo.ok, true);
    assert.equal(wo.ok && wo.updatedMatches[0]?.killsTeamA, 0);
    assert.equal(wo.ok && wo.writesTournamentStatus, false);

    const invalid = computeMatchResultMutation(
      "GROUP_STAGE",
      matches,
      {
        matchId: "m1",
        scoreTeamA: 2,
        scoreTeamB: 2,
        killsTeamA: 0,
        killsTeamB: 0,
        isWalkover: false,
        confirmCascade: false,
      },
      NOW,
    );
    assert.equal(!invalid.ok && invalid.code, "INVALID_SCORE");

    const noTeams = computeMatchResultMutation(
      "GROUP_STAGE",
      [makeMatch({ id: "m1", teamBId: null })],
      {
        matchId: "m1",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 0,
        killsTeamB: 0,
        isWalkover: false,
        confirmCascade: false,
      },
      NOW,
    );
    assert.equal(!noTeams.ok && noTeams.code, "TEAMS_NOT_DEFINED");
  });

  it("computeMatchRevertMutation zeroes group matches and blocks them outside GROUP_STAGE", () => {
    const finished = makeMatch({
      id: "m1",
      status: "FINISHED",
      scoreTeamA: 1,
      winnerTeamId: A,
      loserTeamId: B,
      killsTeamA: 9,
      finishedAt: NOW,
    });
    const ok = computeMatchRevertMutation("GROUP_STAGE", [finished], {
      matchId: "m1",
      confirmCascade: false,
    });
    assert.equal(ok.ok && ok.updatedMatches[0]?.status, "READY");
    assert.equal(ok.ok && ok.updatedMatches[0]?.killsTeamA, 0);

    const blocked = computeMatchRevertMutation("PLAYOFFS", [finished], {
      matchId: "m1",
      confirmCascade: false,
    });
    assert.equal(!blocked.ok && blocked.code, "INVALID_TOURNAMENT_PHASE");
  });

  it("computeSetMatchLive mirrors setMatchLiveAction guards", () => {
    const live = computeSetMatchLive(makeMatch({ id: "m1" }), true);
    assert.equal(live.ok && live.match.status, "LIVE");
    const res = computeSetMatchLive(makeMatch({ id: "m1" }), false);
    assert.equal(res.ok && res.match.status, "READY");
    const finished = computeSetMatchLive(
      makeMatch({ id: "m1", status: "FINISHED" }),
      true,
    );
    assert.equal(!finished.ok && finished.code, "MATCH_ALREADY_FINISHED");
    const noTeam = computeSetMatchLive(
      makeMatch({ id: "m1", teamAId: null }),
      true,
    );
    assert.equal(!noTeam.ok && noTeam.code, "TEAMS_NOT_DEFINED");
    assert.equal(!computeSetMatchLive(undefined, true).ok, true);
  });
});
