import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  checkPreviousGamesFinished,
  computeNextGame,
  deriveGameAdminAlert,
  planScheduleMatch,
  planScheduleMatchGame,
  type ScheduleContext,
  type SchedulePlan,
} from "./match-schedule-engine.ts";
import { applyGamePatches, type SeriesGame } from "./match-series-engine.ts";
import { parseSaoPauloLocalToUtc } from "../../lib/datetime.ts";
import { botLobbyConfigSchema, scheduleMatchSchema } from "./match-schemas.ts";

const NOW = parseSaoPauloLocalToUtc("2026-12-10T12:00").getTime();
const MIN = 60_000;
const at = (local: string) => parseSaoPauloLocalToUtc(local).getTime();

const ctx: ScheduleContext = {
  now: NOW,
  botEnabled: true,
  minLeadMinutes: 10,
  botOnline: true,
};

function game(n: number, overrides: Partial<SeriesGame> = {}): SeriesGame {
  return {
    id: `g${n}`,
    matchId: "m1",
    gameNumber: n,
    status: "SCHEDULED",
    statusReason: null,
    scheduleMode: n === 1 ? "AT_TIME" : "AFTER_PREVIOUS",
    scheduledAt: n === 1 ? at("2026-12-12T20:00") : null,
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

function schedule(
  bestOf: number,
  games: {
    gameNumber: number;
    mode: "AT_TIME" | "AFTER_PREVIOUS";
    scheduledAt: number | null;
  }[],
  existingGames: SeriesGame[] = [],
  overrides: Partial<Parameters<typeof planScheduleMatch>[0]> = {},
) {
  return planScheduleMatch({
    bestOf,
    matchStatus: "READY",
    teamsDefined: true,
    currentBotEnabled: true,
    existingGames,
    games,
    ctx,
    ...overrides,
  });
}

function expectPlan(res: ReturnType<typeof schedule>): SchedulePlan {
  assert.equal(res.ok, true, res.ok ? "" : `${res.code}: ${res.error}`);
  return res as SchedulePlan;
}

function expectError(res: { ok: boolean; code?: string }, code: string) {
  assert.equal(res.ok, false);
  assert.equal(res.code, code);
}

describe("schedule: scheduleMatchAction creates every possible game", () => {
  it("creates 1/2/3/5 rows for Md1/Md2/Md3/Md5; omitted games default to AFTER_PREVIOUS", () => {
    for (const bestOf of [1, 2, 3, 5]) {
      const plan = expectPlan(
        schedule(bestOf, [
          {
            gameNumber: 1,
            mode: "AT_TIME",
            scheduledAt: at("2026-12-12T20:00"),
          },
        ]),
      );
      assert.equal(plan.creates.length, bestOf, `Md${bestOf}`);
      assert.deepEqual(
        plan.creates.map((c) => c.gameNumber),
        Array.from({ length: bestOf }, (_, i) => i + 1),
      );
      assert.equal(plan.creates[0]?.scheduleMode, "AT_TIME");
      for (const c of plan.creates.slice(1)) {
        assert.equal(c.scheduleMode, "AFTER_PREVIOUS");
        assert.equal(c.scheduledAt, null);
      }
      assert.equal(plan.matchScheduledAt, at("2026-12-12T20:00"));
      assert.equal(plan.wakeBot, true);
    }
  });

  it("rejects game 1 without date or in AFTER_PREVIOUS mode", () => {
    expectError(
      schedule(3, [{ gameNumber: 1, mode: "AT_TIME", scheduledAt: null }]),
      "FIRST_GAME_REQUIRES_TIME",
    );
    expectError(
      schedule(3, [
        { gameNumber: 1, mode: "AFTER_PREVIOUS", scheduledAt: null },
      ]),
      "FIRST_GAME_REQUIRES_TIME",
    );
    expectError(
      schedule(3, [
        { gameNumber: 2, mode: "AFTER_PREVIOUS", scheduledAt: null },
      ]),
      "FIRST_GAME_REQUIRES_TIME",
    );
  });

  it("rejects games beyond bestOf, undefined teams and finished series", () => {
    expectError(
      schedule(1, [
        { gameNumber: 1, mode: "AT_TIME", scheduledAt: at("2026-12-12T20:00") },
        { gameNumber: 2, mode: "AFTER_PREVIOUS", scheduledAt: null },
      ]),
      "INVALID_GAME_NUMBER",
    );
    const g1 = [
      {
        gameNumber: 1,
        mode: "AT_TIME" as const,
        scheduledAt: at("2026-12-12T20:00"),
      },
    ];
    expectError(
      schedule(3, g1, [], { teamsDefined: false }),
      "TEAMS_NOT_DEFINED",
    );
    expectError(
      schedule(3, g1, [], { matchStatus: "FINISHED" }),
      "SERIES_FINISHED",
    );
  });

  it("Md3 with one game per day (games 1, 2 and 3 AT_TIME on consecutive days)", () => {
    const plan = expectPlan(
      schedule(3, [
        { gameNumber: 1, mode: "AT_TIME", scheduledAt: at("2026-12-12T20:00") },
        { gameNumber: 2, mode: "AT_TIME", scheduledAt: at("2026-12-13T20:00") },
        { gameNumber: 3, mode: "AT_TIME", scheduledAt: at("2026-12-14T20:00") },
      ]),
    );
    assert.deepEqual(
      plan.creates.map((c) => [c.scheduleMode, c.scheduledAt]),
      [
        ["AT_TIME", Date.parse("2026-12-12T23:00:00Z")],
        ["AT_TIME", Date.parse("2026-12-13T23:00:00Z")],
        ["AT_TIME", Date.parse("2026-12-14T23:00:00Z")],
      ],
    );
  });

  it("with bot, AT_TIME games need the minimum lead time; without bot they don't", () => {
    const soon = NOW + 5 * MIN;
    expectError(
      schedule(1, [{ gameNumber: 1, mode: "AT_TIME", scheduledAt: soon }]),
      "SCHEDULE_TOO_SOON",
    );
    const plan = expectPlan(
      schedule(1, [{ gameNumber: 1, mode: "AT_TIME", scheduledAt: soon }], [], {
        ctx: { ...ctx, botEnabled: false },
      }),
    );
    assert.equal(plan.creates[0]?.botEnabled, false);
    assert.equal(plan.wakeBot, false);
  });

  it("rejects AT_TIME games out of chronological order on creation", () => {
    expectError(
      schedule(3, [
        { gameNumber: 1, mode: "AT_TIME", scheduledAt: at("2026-12-12T20:00") },
        { gameNumber: 2, mode: "AFTER_PREVIOUS", scheduledAt: null },
        { gameNumber: 3, mode: "AT_TIME", scheduledAt: at("2026-12-12T19:00") },
      ]),
      "SCHEDULE_ORDER",
    );
  });
});

describe("schedule: rescheduling games", () => {
  const md3 = () => [
    game(1),
    game(2, { scheduleMode: "AT_TIME", scheduledAt: at("2026-12-13T20:00") }),
    game(3, { scheduleMode: "AT_TIME", scheduledAt: at("2026-12-14T20:00") }),
  ];

  function reschedule(
    games: SeriesGame[],
    gameId: string,
    mode: "AT_TIME" | "AFTER_PREVIOUS",
    scheduledAt: number | null,
    overrides: Partial<Parameters<typeof planScheduleMatchGame>[0]> = {},
  ) {
    return planScheduleMatchGame({
      matchStatus: "READY",
      seriesBotEnabled: true,
      games,
      gameId,
      mode,
      scheduledAt,
      ctx,
      ...overrides,
    });
  }

  it("reschedules game 2 before game 1 happens", () => {
    const res = reschedule(md3(), "g2", "AT_TIME", at("2026-12-13T21:30"));
    const plan = expectPlan(res);
    const next = applyGamePatches(md3(), plan.patches);
    assert.equal(next[1]?.scheduledAt, at("2026-12-13T21:30"));
    assert.equal(next[1]?.status, "SCHEDULED");
    assert.equal(plan.matchScheduledAt, at("2026-12-12T20:00"));
  });

  it("game 2 at or before game 1 → order error", () => {
    expectError(
      reschedule(md3(), "g2", "AT_TIME", at("2026-12-12T20:00")),
      "SCHEDULE_ORDER",
    );
    expectError(
      reschedule(md3(), "g2", "AT_TIME", at("2026-12-12T19:00")),
      "SCHEDULE_ORDER",
    );
  });

  it("moving game 1 after an AT_TIME game 2 → order error", () => {
    expectError(
      reschedule(md3(), "g1", "AT_TIME", at("2026-12-13T21:00")),
      "SCHEDULE_ORDER",
    );
  });

  it("rescheduling game 1 updates matches.scheduled_at; game 1 can't be AFTER_PREVIOUS", () => {
    const plan = expectPlan(
      reschedule(md3(), "g1", "AT_TIME", at("2026-12-12T18:00")),
    );
    assert.equal(plan.matchScheduledAt, at("2026-12-12T18:00"));
    expectError(
      reschedule(md3(), "g1", "AFTER_PREVIOUS", null),
      "FIRST_GAME_REQUIRES_TIME",
    );
  });

  it("game with an open lobby can't be rescheduled", () => {
    for (const status of [
      "CREATING_LOBBY",
      "WAITING_PLAYERS",
      "WAITING_PDG",
      "COUNTDOWN",
      "IN_PROGRESS",
    ] as const) {
      const games = md3().map((g) =>
        g.id === "g1" ? { ...g, status, hasLobby: true } : g,
      );
      expectError(
        reschedule(games, "g1", "AT_TIME", at("2026-12-12T21:00")),
        "LOBBY_ACTIVE",
      );
    }
    const finished = md3().map((g) =>
      g.id === "g1"
        ? { ...g, status: "FINISHED" as const, winnerTeamId: "a" }
        : g,
    );
    expectError(
      reschedule(finished, "g1", "AT_TIME", at("2026-12-12T21:00")),
      "GAME_ALREADY_STARTED",
    );
  });

  it("CANCELLED (NO_SHOW_BOTH) game goes back to SCHEDULED with the lobby cleared", () => {
    const games = md3().map((g) =>
      g.id === "g1"
        ? {
            ...g,
            status: "CANCELLED" as const,
            statusReason: "NO_SHOW_BOTH",
            hasLobby: true,
          }
        : g,
    );
    const plan = expectPlan(
      reschedule(games, "g1", "AT_TIME", at("2026-12-12T22:00")),
    );
    const next = applyGamePatches(games, plan.patches);
    assert.equal(next[0]?.status, "SCHEDULED");
    assert.equal(next[0]?.statusReason, null);
    assert.equal(next[0]?.hasLobby, false);
    assert.equal(next[0]?.scheduledAt, at("2026-12-12T22:00"));
    assert.equal(plan.wakeBot, true);
  });

  it("NOT_NEEDED games can't be rescheduled", () => {
    const games = md3().map((g) =>
      g.id === "g3"
        ? { ...g, status: "CANCELLED" as const, statusReason: "NOT_NEEDED" }
        : g,
    );
    expectError(
      reschedule(games, "g3", "AT_TIME", at("2026-12-15T20:00")),
      "GAME_NOT_NEEDED",
    );
  });

  it("switching to AFTER_PREVIOUS with the previous game FINISHED activates it now", () => {
    const games = md3().map((g) =>
      g.id === "g1"
        ? {
            ...g,
            status: "FINISHED" as const,
            winnerTeamId: "a",
            endedAt: NOW - 30 * MIN,
          }
        : g,
    );
    const plan = expectPlan(reschedule(games, "g2", "AFTER_PREVIOUS", null));
    assert.deepEqual(plan.activatedGameIds, ["g2"]);
    const g2 = applyGamePatches(games, plan.patches)[1];
    assert.equal(g2?.scheduleMode, "AFTER_PREVIOUS");
    assert.equal(g2?.scheduledAt, NOW);
    assert.equal(g2?.lobbyRequestedAt, NOW);

    expectError(
      reschedule(games, "g2", "AFTER_PREVIOUS", null, {
        ctx: { ...ctx, botOnline: false },
      }),
      "BOT_OFFLINE",
    );
  });

  it("switching to AFTER_PREVIOUS with the previous game pending keeps the time empty", () => {
    const plan = expectPlan(reschedule(md3(), "g3", "AFTER_PREVIOUS", null));
    const g3 = applyGamePatches(md3(), plan.patches)[2];
    assert.equal(g3?.scheduledAt, null);
    assert.equal(g3?.lobbyRequestedAt, null);
    assert.deepEqual(plan.activatedGameIds, []);
  });

  it("scheduleMatchAction on existing rows reschedules only changed games and toggles the bot", () => {
    const plan = expectPlan(
      schedule(
        3,
        [
          {
            gameNumber: 1,
            mode: "AT_TIME",
            scheduledAt: at("2026-12-12T20:00"),
          },
          {
            gameNumber: 2,
            mode: "AT_TIME",
            scheduledAt: at("2026-12-13T22:00"),
          },
        ],
        md3(),
        { ctx: { ...ctx, botEnabled: false } },
      ),
    );
    assert.equal(plan.creates.length, 0);
    const next = applyGamePatches(md3(), plan.patches);
    assert.equal(next[1]?.scheduledAt, at("2026-12-13T22:00"));
    assert.deepEqual(
      next.map((g) => g.botEnabled),
      [false, false, false],
    );

    const blocked = schedule(
      3,
      [],
      md3().map((g) =>
        g.id === "g1" ? { ...g, status: "WAITING_PDG" as const } : g,
      ),
      { ctx: { ...ctx, botEnabled: false } },
    );
    expectError(blocked, "LOBBY_ACTIVE");
  });
});

describe("schedule: DTO derivations", () => {
  it("nextGame is the first non-final game; null once the series is finished", () => {
    const games = [
      {
        gameNumber: 1,
        status: "FINISHED" as const,
        scheduledAt: 1,
        scheduleMode: "AT_TIME" as const,
      },
      {
        gameNumber: 2,
        status: "SCHEDULED" as const,
        scheduledAt: null,
        scheduleMode: "AFTER_PREVIOUS" as const,
      },
      {
        gameNumber: 3,
        status: "SCHEDULED" as const,
        scheduledAt: 99,
        scheduleMode: "AT_TIME" as const,
      },
    ];
    assert.deepEqual(computeNextGame(games, "LIVE"), {
      gameNumber: 2,
      scheduleMode: "AFTER_PREVIOUS",
      scheduledAt: null,
    });
    assert.equal(computeNextGame(games, "FINISHED"), null);
  });

  it("derives admin alerts", () => {
    const base = {
      gameNumber: 2,
      status: "SCHEDULED" as const,
      statusReason: null,
      scheduledAt: NOW + 5 * MIN,
      lobbyRequestedAt: null,
      noShowAlertedAt: null,
      botEnabled: true,
    };
    const dctx = { now: NOW, leadMinutes: 10, seriesBotEnabled: true };
    const series = [
      { gameNumber: 1, status: "ERROR" as const },
      { gameNumber: 2, status: "SCHEDULED" as const },
    ];
    assert.equal(
      deriveGameAdminAlert(base, series, dctx),
      "PREVIOUS_GAME_PENDING",
    );
    assert.equal(
      deriveGameAdminAlert(
        { ...base, scheduledAt: NOW + 60 * MIN },
        series,
        dctx,
      ),
      null,
    );
    assert.equal(
      deriveGameAdminAlert(
        { ...base, status: "CANCELLED", statusReason: "NO_SHOW_BOTH" },
        series,
        dctx,
      ),
      "NO_SHOW_BOTH",
    );
    assert.equal(
      deriveGameAdminAlert(
        {
          ...base,
          status: "WAITING_PLAYERS",
          statusReason: "WO_BLOCKED_STEAM_DISCONNECTED",
        },
        series,
        dctx,
      ),
      "WO_BLOCKED",
    );
    assert.equal(
      deriveGameAdminAlert(
        { ...base, status: "WAITING_PDG", noShowAlertedAt: NOW },
        series,
        dctx,
      ),
      "TEAMS_WITHOUT_PDG",
    );
    assert.equal(
      deriveGameAdminAlert(
        { ...base, statusReason: "SCHEDULE_PASSED" },
        series,
        dctx,
      ),
      "SCHEDULE_PASSED",
    );
  });
});

describe("schedule: input schemas", () => {
  it("scheduleMatchSchema requires a date for AT_TIME games", () => {
    assert.equal(
      scheduleMatchSchema.safeParse({
        tournamentId: "t",
        matchId: "m",
        botEnabled: true,
        games: [{ gameNumber: 1, mode: "AT_TIME", scheduledAtLocal: null }],
      }).success,
      false,
    );
    assert.equal(
      scheduleMatchSchema.safeParse({
        tournamentId: "t",
        matchId: "m",
        games: [
          {
            gameNumber: 1,
            mode: "AT_TIME",
            scheduledAtLocal: "2026-12-12T20:00",
          },
        ],
      }).success,
      true,
    );
  });

  it("botLobbyConfigSchema enforces the limits of §3.2", () => {
    assert.equal(botLobbyConfigSchema.safeParse({}).success, true);
    assert.equal(
      botLobbyConfigSchema.safeParse({
        leadMinutes: 10,
        noShowWalkoverMinutes: 10,
        noShowWarningMinutes: 5,
        dotaTvDelay: 120,
      }).success,
      true,
    );
    assert.equal(
      botLobbyConfigSchema.safeParse({ leadMinutes: 61 }).success,
      false,
    );
    assert.equal(
      botLobbyConfigSchema.safeParse({ noShowWalkoverMinutes: 4 }).success,
      false,
    );
    assert.equal(
      botLobbyConfigSchema.safeParse({ dotaTvDelay: 60 }).success,
      false,
    );
    assert.equal(
      botLobbyConfigSchema.safeParse({
        noShowWalkoverMinutes: 5,
        noShowWarningMinutes: 5,
      }).success,
      false,
    );
    assert.equal(
      botLobbyConfigSchema.safeParse({ unknownKey: 1 }).success,
      false,
    );
  });
});

describe("match-schedule-engine: checkPreviousGamesFinished (Criar/Recriar sala)", () => {
  const finished = (n: number) =>
    game(n, { status: "FINISHED", winnerTeamId: "team-a" });

  it("game 1 never depends on previous games", () => {
    assert.equal(checkPreviousGamesFinished([game(1), game(2)], 1), null);
  });

  it("allows game 3 when games 1 and 2 are FINISHED", () => {
    assert.equal(
      checkPreviousGamesFinished([finished(1), finished(2), game(3)], 3),
      null,
    );
  });

  it("PREVIOUS_GAME_PENDING when an earlier game is still pending", () => {
    for (const status of [
      "SCHEDULED",
      "IN_PROGRESS",
      "RESULT_PENDING",
      "ERROR",
    ] as const) {
      const res = checkPreviousGamesFinished(
        [finished(1), game(2, { status }), game(3)],
        3,
      );
      assert.equal(res?.code, "PREVIOUS_GAME_PENDING", status);
      assert.equal(
        res?.error,
        "A sala só pode ser criada depois que o jogo anterior terminar.",
      );
    }
  });
});
